import { describe, expect, it } from "vite-plus/test";

import { resolveComposerPlanMode } from "./composerPlanMode";

describe("resolveComposerPlanMode", () => {
  const claude = { showInteractionModeToggle: true };

  it("keeps a plan thread in plan mode when the draft has no choice of its own", () => {
    expect(
      resolveComposerPlanMode({
        provider: claude,
        draftInteractionMode: null,
        threadInteractionMode: "plan",
      }),
    ).toEqual({ available: true, interactionMode: "plan" });
  });

  it("lets the composer's switch override the thread's mode", () => {
    expect(
      resolveComposerPlanMode({
        provider: claude,
        draftInteractionMode: "default",
        threadInteractionMode: "plan",
      }),
    ).toEqual({ available: true, interactionMode: "default" });
  });

  it("starts a new thread in build mode", () => {
    expect(
      resolveComposerPlanMode({
        provider: claude,
        draftInteractionMode: null,
        threadInteractionMode: undefined,
      }),
    ).toEqual({ available: true, interactionMode: "default" });
  });

  it.each([
    ["declares no toggle", { showInteractionModeToggle: false }],
    ["leaves the toggle unset", {}],
    ["is not known yet", null],
  ])("runs in build mode when the provider %s", (_case, provider) => {
    expect(
      resolveComposerPlanMode({
        provider,
        draftInteractionMode: "plan",
        threadInteractionMode: "plan",
      }),
    ).toEqual({ available: false, interactionMode: "default" });
  });
});
