import type { Settings as ClaudeSdkSettings } from "@anthropic-ai/claude-agent-sdk";
import type { ClaudeSettings, ModelSelection, ServerProvider } from "@t3tools/contracts";
import type { ManagedServerProvider } from "@t3tools/provider-core/server/snapshot";
import { fromLenientJson } from "@t3tools/shared/schemaJson";
import * as Effect from "effect/Effect";
import * as Equal from "effect/Equal";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as PubSub from "effect/PubSub";
import * as Ref from "effect/Ref";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";

import { compileClaudeModelSelection } from "../claudeModelOptions.ts";
import { claudeLocalSettingsDirectory } from "./Drivers/ClaudeHome.ts";

// Claude Code's isEnvTruthy.
function isClaudeEnvTruthy(value: string | undefined): boolean {
  return value !== undefined && ["1", "true", "yes", "on"].includes(value.trim().toLowerCase());
}

const decodeClaudeCompactSettings = Schema.decodeUnknownOption(
  Schema.fromJsonString(
    Schema.Struct({
      autoCompactEnabled: Schema.optionalKey(Schema.Unknown),
      autoCompactWindow: Schema.optionalKey(Schema.Unknown),
      modelSettings: Schema.optionalKey(Schema.Unknown),
    }),
  ),
);
const decodeClaudeCompactWindow = Schema.decodeUnknownOption(Schema.Int);
// Claude Code reads token-count env values like "400k" or "1M": trimmed, optional k/m multiplier.
const parseClaudeEnvTokenCount = (value: string) => {
  const trimmed = value.trim();
  const suffix = trimmed.slice(-1).toLowerCase();
  const multiplier = suffix === "k" ? 1_000 : suffix === "m" ? 1_000_000 : 1;
  return Number(multiplier === 1 ? trimmed : trimmed.slice(0, -1)) * multiplier;
};
const decodeClaudeEnvSettings = Schema.decodeUnknownOption(
  fromLenientJson(
    Schema.StructWithRest(
      Schema.Struct({ env: Schema.optionalKey(Schema.Record(Schema.String, Schema.Unknown)) }),
      [Schema.Record(Schema.String, Schema.Unknown)],
    ),
  ),
);

/** Where one Claude session's settings come from. A null `cwd` reads only the user's own. */
export interface ClaudeSettingsSource {
  readonly settings: Pick<ClaudeSettings, "autoCompactWindow">;
  readonly environment: NodeJS.ProcessEnv;
  readonly homePath: string;
  readonly cwd: string | null;
  readonly launchArgSettings: ClaudeSdkSettings | undefined;
}

const settingsFilesByPrecedence = Effect.fn("claudeAutoCompact.settingsFilesByPrecedence")(
  function* (homePath: string, cwd: string | null) {
    const path = yield* Path.Path;
    const localDirectory = cwd === null ? null : yield* claudeLocalSettingsDirectory(cwd);
    return [
      ...(cwd === null || localDirectory === null
        ? []
        : [
            path.join(localDirectory, ".claude", "settings.local.json"),
            ...(localDirectory === cwd ? [] : [path.join(cwd, ".claude", "settings.local.json")]),
            path.join(cwd, ".claude", "settings.json"),
          ]),
      path.join(homePath, "settings.json"),
    ];
  },
);

/**
 * The settings files Claude Code reads now, since they can change while its process stays alive.
 * Precedence: --settings > root local > cwd local > project > user > process environment.
 */
export const readClaudeSettingsSnapshot = Effect.fn("claudeAutoCompact.readSettingsSnapshot")(
  function* (source: ClaudeSettingsSource) {
    const fileSystem = yield* FileSystem.FileSystem;
    const rawFiles = yield* Effect.forEach(
      yield* settingsFilesByPrecedence(source.homePath, source.cwd),
      (filePath) => fileSystem.readFileString(filePath).pipe(Effect.orElseSucceed(() => undefined)),
      { concurrency: "unbounded" },
    );
    const contents = rawFiles.filter((raw): raw is string => raw !== undefined);
    const envSources = [
      source.launchArgSettings?.env,
      ...contents.map((raw) => Option.getOrUndefined(decodeClaudeEnvSettings(raw))?.env),
      source.environment,
    ];
    const readEnv = (name: string) => {
      for (const envSource of envSources) {
        const value = envSource?.[name];
        if (typeof value === "string") return value;
      }
      return undefined;
    };
    return { contents, readEnv };
  },
);

/** The window each model auto-compacts after, as a token count, or "" when nothing limits it. */
export type ClaudeAutoCompactWindows = (modelSelection: ModelSelection) => string;

export const NO_AUTO_COMPACT_WINDOWS: ClaudeAutoCompactWindows = () => "";

export const readClaudeAutoCompactWindows = Effect.fn("claudeAutoCompact.readWindows")(function* (
  source: ClaudeSettingsSource,
) {
  const { launchArgSettings } = source;
  const launchEnvString = (name: string) => {
    const value = launchArgSettings?.env?.[name];
    return typeof value === "string" ? value : undefined;
  };
  // Launch flags have highest precedence; return early without touching disk when compaction is off.
  if (
    isClaudeEnvTruthy(launchEnvString("DISABLE_COMPACT")) ||
    isClaudeEnvTruthy(launchEnvString("DISABLE_AUTO_COMPACT")) ||
    launchArgSettings?.autoCompactEnabled === false
  ) {
    return NO_AUTO_COMPACT_WINDOWS;
  }
  const { contents, readEnv } = yield* readClaudeSettingsSnapshot(source);
  // With auto-compaction off Claude never compacts, so there is no threshold to report.
  if (
    isClaudeEnvTruthy(readEnv("DISABLE_COMPACT")) ||
    isClaudeEnvTruthy(readEnv("DISABLE_AUTO_COMPACT"))
  ) {
    return NO_AUTO_COMPACT_WINDOWS;
  }
  const compactSources = [
    launchArgSettings,
    ...contents.map((raw) => Option.getOrUndefined(decodeClaudeCompactSettings(raw))),
  ];
  const explicitEnabled = compactSources.find(
    (entry) => typeof entry?.autoCompactEnabled === "boolean",
  );
  if (explicitEnabled?.autoCompactEnabled === false) return NO_AUTO_COMPACT_WINDOWS;
  const configured = source.settings.autoCompactWindow;
  if (configured !== "") return () => configured;
  const validWindow = (value: unknown) => {
    const selected = Option.getOrUndefined(decodeClaudeCompactWindow(value));
    return typeof selected === "number" && selected >= 100_000 && selected <= 1_000_000
      ? String(selected)
      : undefined;
  };
  // Claude gives CLAUDE_CODE_AUTO_COMPACT_WINDOW precedence over the autoCompactWindow keys.
  const envValue = readEnv("CLAUDE_CODE_AUTO_COMPACT_WINDOW");
  const envWindow =
    envValue === undefined ? undefined : validWindow(parseClaudeEnvTokenCount(envValue));
  if (envWindow !== undefined) return () => envWindow;
  const windowFrom = (settings: unknown, model: string) => {
    if (typeof settings !== "object" || settings === null) return undefined;
    const models = Reflect.get(settings, "modelSettings");
    const modelSetting =
      typeof models === "object" && models !== null ? Reflect.get(models, model) : undefined;
    const modelWindow =
      typeof modelSetting === "object" && modelSetting !== null
        ? Reflect.get(modelSetting, "autoCompactWindow")
        : undefined;
    return modelWindow === "auto"
      ? ""
      : (validWindow(modelWindow) ?? validWindow(Reflect.get(settings, "autoCompactWindow")));
  };
  const windows: ClaudeAutoCompactWindows = (modelSelection) => {
    const model = compileClaudeModelSelection(modelSelection).apiModelId.replace(/\[1m\]$/i, "");
    for (const entry of compactSources) {
      const value = windowFrom(entry, model);
      if (value !== undefined) return value;
    }
    return "";
  };
  return windows;
});

/**
 * Emits when the user's own settings file changes, appears or goes away. It compares the file's
 * stamp instead of watching the folder, because a dotfiles symlink changes in another folder.
 */
export const claudeUserSettingsChanges = (homePath: string) =>
  Stream.unwrap(
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const stamp = fileSystem.stat(path.join(homePath, "settings.json")).pipe(
        Effect.map((info) => `${info.mtime.valueOrUndefined?.getTime()}:${info.size}`),
        Effect.orElseSucceed(() => null),
      );
      return Stream.tick("2 seconds").pipe(
        Stream.mapEffect(() => stamp),
        Stream.changes,
        Stream.as(undefined),
      );
    }),
  );

const withAutoCompactWindows = (
  provider: ServerProvider,
  windows: ClaudeAutoCompactWindows,
): ServerProvider => ({
  ...provider,
  models: provider.models.map((model) => {
    const autoCompactWindow = Number(
      windows({ instanceId: provider.instanceId, model: model.slug }),
    );
    return autoCompactWindow > 0 ? { ...model, autoCompactWindow } : model;
  }),
});

/**
 * Adds each model's auto-compact window to a Claude provider's snapshots, and publishes a new one
 * when the user edits the limit in Claude Code while the provider is running.
 */
export const reportClaudeAutoCompactWindows = Effect.fn("claudeAutoCompact.reportWindows")(
  function* (input: {
    readonly managed: ManagedServerProvider;
    readonly readWindows: Effect.Effect<ClaudeAutoCompactWindows>;
    readonly settingsChanges: Stream.Stream<void>;
  }) {
    const { managed, readWindows } = input;
    const windowsRef = yield* Ref.make(yield* readWindows);
    const limitChanges = yield* Effect.acquireRelease(
      PubSub.unbounded<ServerProvider>(),
      PubSub.shutdown,
    );
    const withCurrentWindows = (provider: ServerProvider) =>
      Ref.get(windowsRef).pipe(Effect.map((windows) => withAutoCompactWindows(provider, windows)));

    yield* input.settingsChanges.pipe(
      Stream.runForEach(() =>
        Effect.gen(function* () {
          const windows = yield* readWindows;
          const previousWindows = yield* Ref.getAndSet(windowsRef, windows);
          if (yield* managed.isAwaitingFirstCheck ?? Effect.succeed(false)) return;
          const provider = yield* managed.getSnapshot;
          const next = withAutoCompactWindows(provider, windows);
          if (Equal.equals(next, withAutoCompactWindows(provider, previousWindows))) return;
          yield* PubSub.publish(limitChanges, next);
        }),
      ),
      Effect.forkScoped,
    );

    return {
      ...managed,
      getSnapshot: managed.getSnapshot.pipe(Effect.flatMap(withCurrentWindows)),
      refresh: managed.refresh.pipe(Effect.flatMap(withCurrentWindows)),
      streamChanges: Stream.merge(
        Stream.suspend(() => managed.streamChanges).pipe(Stream.mapEffect(withCurrentWindows)),
        Stream.fromPubSub(limitChanges),
      ),
    } satisfies ManagedServerProvider;
  },
);
