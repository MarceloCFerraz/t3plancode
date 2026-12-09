import type { ProviderInteractionMode, ServerProvider } from "@t3tools/contracts";
import { T, useGT } from "gt-react";
import { createContext, type ReactNode, use } from "react";

import { type ComposerThreadTarget, useComposerDraftStore } from "../../composerDraftStore";
import { cn } from "../../lib/utils";
import {
  type RuntimeModeLimitsTarget,
  RuntimeModeLimitsTargetContext,
} from "../../state/runtimeModeLimits";
import { DEFAULT_INTERACTION_MODE } from "../../types";
import { MenuCheckboxItem } from "../ui/menu";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import { Switch } from "../ui/switch";
import { ComposerControl, type ComposerControlSize } from "./ComposerControl";

/** The composer's Plan switch: on, the next turn runs in the provider's native plan mode. */
export interface ComposerPlanModeControl {
  readonly enabled: boolean;
  readonly onChange: (enabled: boolean) => void;
}

/** The Plan switch for the composer on screen, or null when its provider has no plan mode. */
const ComposerPlanModeContext = createContext<ComposerPlanModeControl | null>(null);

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
 * The Plan toggle beside a permissions chip: "Plan" and a switch that turns plan mode on or off
 * for the next turn. `renderLabel` wraps "Plan" in the neighbouring chip's own label element so it
 * sizes, trims and hides like the permission label. Renders nothing for a provider without plan
 * mode.
 */
export function ComposerPlanModeToggle(props: {
  readonly size: ComposerControlSize;
  readonly className?: string;
  readonly renderLabel: (text: ReactNode) => ReactNode;
}) {
  const gt = useGT();
  const control = use(ComposerPlanModeContext);
  if (!control) return null;
  const tooltip = control.enabled
    ? gt`Plan mode is on: the agent proposes a plan and waits for approval before editing.`
    : gt`Plan mode is off. Turn it on to have the agent plan first.`;
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <ComposerControl
            render={<label />}
            size={props.size}
            data-composer-plan-mode
            className={props.className}
          />
        }
      >
        <span className={cn(!control.enabled && "opacity-60")}>
          {props.renderLabel(<T>Plan</T>)}
        </span>
        <Switch
          size="sm"
          checked={control.enabled}
          onCheckedChange={control.onChange}
          aria-label={gt`Plan mode`}
        />
      </TooltipTrigger>
      <TooltipPopup side="top">{tooltip}</TooltipPopup>
    </Tooltip>
  );
}
