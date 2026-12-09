import type { ProviderInteractionMode, ServerProvider } from "@t3tools/contracts";
import { T } from "gt-react";
import { ListChecksIcon } from "lucide-react";
import { createContext, type ReactNode, use } from "react";

import { type ComposerThreadTarget, useComposerDraftStore } from "../../composerDraftStore";
import { cn } from "../../lib/utils";
import {
  type RuntimeModeLimitsTarget,
  RuntimeModeLimitsTargetContext,
} from "../../state/runtimeModeLimits";
import { DEFAULT_INTERACTION_MODE } from "../../types";
import { MenuCheckboxItem } from "../ui/menu";

/** The composer's Plan switch: on, the next turn runs in the provider's native plan mode. */
export interface ComposerPlanModeControl {
  readonly enabled: boolean;
  readonly onChange: (enabled: boolean) => void;
}

/** The Plan switch for the composer on screen, or null when its provider has no plan mode. */
const ComposerPlanModeContext = createContext<ComposerPlanModeControl | null>(null);

/** True while the composer's next turn is set to run in plan mode. */
export function useComposerPlanModeActive(): boolean {
  return use(ComposerPlanModeContext)?.enabled === true;
}

/**
 * Everything a permissions picker reads from its composer: the folder whose runtime-mode limits
 * apply, and the Plan switch. One element so call sites keep a single wrapper.
 */
export function ComposerPermissionsScope(props: {
  readonly limitsFor: RuntimeModeLimitsTarget | null;
  readonly planMode: ComposerPlanModeControl | null;
  readonly children: ReactNode;
}) {
  return (
    <RuntimeModeLimitsTargetContext value={props.limitsFor}>
      <ComposerPlanModeContext value={props.planMode}>{props.children}</ComposerPlanModeContext>
    </RuntimeModeLimitsTargetContext>
  );
}

/**
 * The interaction mode the next turn runs in. Plan is offered only by providers that declare an
 * interaction-mode toggle; for any other provider the turn always runs in the default mode.
 */
export function resolveComposerPlanMode(input: {
  readonly provider: Pick<ServerProvider, "showInteractionModeToggle"> | null | undefined;
  readonly draftInteractionMode: ProviderInteractionMode | null | undefined;
  readonly threadInteractionMode: ProviderInteractionMode | null | undefined;
}): { readonly available: boolean; readonly interactionMode: ProviderInteractionMode } {
  const available = input.provider?.showInteractionModeToggle === true;
  if (!available) return { available, interactionMode: DEFAULT_INTERACTION_MODE };
  return {
    available,
    interactionMode:
      input.draftInteractionMode ?? input.threadInteractionMode ?? DEFAULT_INTERACTION_MODE,
  };
}

/**
 * The composer's interaction mode and its Plan switch. The choice lives on the composer draft, so
 * it survives reloads and sticks to the thread until switched off.
 */
export function useComposerPlanMode(input: {
  readonly draftTarget: ComposerThreadTarget;
  readonly isLocalDraftThread: boolean;
  readonly threadInteractionMode: ProviderInteractionMode | undefined;
  readonly provider: Pick<ServerProvider, "showInteractionModeToggle"> | null | undefined;
}): {
  readonly interactionMode: ProviderInteractionMode;
  readonly control: ComposerPlanModeControl | null;
} {
  const draftInteractionMode = useComposerDraftStore(
    (store) => store.getComposerDraft(input.draftTarget)?.interactionMode ?? null,
  );
  const setDraftInteractionMode = useComposerDraftStore((store) => store.setInteractionMode);
  const setDraftThreadContext = useComposerDraftStore((store) => store.setDraftThreadContext);
  const { available, interactionMode } = resolveComposerPlanMode({
    provider: input.provider,
    draftInteractionMode,
    threadInteractionMode: input.threadInteractionMode,
  });
  if (!available) return { interactionMode, control: null };
  const onChange = (enabled: boolean) => {
    const nextMode: ProviderInteractionMode = enabled ? "plan" : "default";
    setDraftInteractionMode(input.draftTarget, nextMode);
    if (input.isLocalDraftThread) {
      setDraftThreadContext(input.draftTarget, { interactionMode: nextMode });
    }
  };
  return { interactionMode, control: { enabled: interactionMode === "plan", onChange } };
}

/** The Plan switch row inside a permissions picker; renders nothing without plan support. */
export function ComposerPlanModeSwitch() {
  const control = use(ComposerPlanModeContext);
  if (!control) return null;
  return (
    <MenuCheckboxItem
      variant="switch"
      checked={control.enabled}
      onCheckedChange={control.onChange}
      className="-mx-2"
    >
      <span className="grid gap-0.5">
        <span className="text-sm">
          <T>Plan first</T>
        </span>
        <span className="text-muted-foreground text-xs">
          <T>Propose a plan and wait for approval before editing.</T>
        </span>
      </span>
    </MenuCheckboxItem>
  );
}

/**
 * A "Plan" tag beside a permissions chip while the next turn runs in plan mode. It takes the
 * chip's color, and `renderLabel` wraps its text in the chip's own label element so it sizes,
 * trims and hides exactly like the permission label beside it. `className` sets the leading space
 * so the tag sits as far from the permission label as neighbouring controls sit from each other.
 */
export function ComposerPlanModeBadge(props: {
  readonly active: boolean;
  readonly className: string;
  readonly iconClassName: string;
  readonly renderLabel: (text: ReactNode) => ReactNode;
}) {
  if (!props.active) return null;
  return (
    <span
      data-composer-plan-mode
      className={cn("inline-flex min-w-0 shrink-0 items-center gap-1.5", props.className)}
    >
      <ListChecksIcon
        aria-hidden="true"
        data-composer-control-icon
        className={cn("shrink-0", props.iconClassName)}
      />
      {props.renderLabel(<T>Plan</T>)}
    </span>
  );
}
