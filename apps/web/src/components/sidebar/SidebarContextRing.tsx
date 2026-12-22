import { useAtomValue } from "@effect/atom-react";
import type {
  EnvironmentId,
  OrchestrationV2ShellContextWindow,
  ProviderInstanceId,
} from "@t3tools/contracts";
import { claudeAutoCompactWindowSetting } from "@t3tools/contracts/settings";
import { formatTokens } from "@t3tools/shared/usageFormat";
import { useGT } from "gt-react";

import { useFormattingLocale } from "../../i18n/I18nProvider";
import { contextTokenLimit, contextWindowTone } from "../../lib/contextWindow";
import { cn } from "../../lib/utils";
import { serverEnvironment } from "../../state/server";
import { ProgressRing } from "../ui/progress-ring";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";

const HOVER_CLASS_NAME = {
  success: "hover:text-success",
  warning: "hover:text-warning",
  error: "hover:text-error",
} as const;

/**
 * How close a thread is to its auto-compact limit: gray like the time beside it, coloured while
 * hovered. Past the limit the ring stays full.
 */
export function SidebarContextRing(props: {
  readonly environmentId: EnvironmentId;
  readonly providerInstanceId: ProviderInstanceId;
  readonly contextWindow: OrchestrationV2ShellContextWindow;
}) {
  const gt = useGT();
  const locale = useFormattingLocale();
  const settings = useAtomValue(serverEnvironment.settingsValueAtom(props.environmentId));
  const { usedTokens } = props.contextWindow;
  const limit = contextTokenLimit(
    props.contextWindow,
    settings && claudeAutoCompactWindowSetting(settings, props.providerInstanceId),
  );
  const usedPercent = Math.min(100, (usedTokens / limit) * 100);
  const label = gt`${{ used: formatTokens(usedTokens, locale) }} / ${{ max: formatTokens(limit, locale) }} tokens`;
  return (
    <SharedTooltipTrigger
      render={
        <span
          role="img"
          aria-label={label}
          className={cn(
            "inline-flex shrink-0 items-center text-secondary-label",
            HOVER_CLASS_NAME[contextWindowTone(usedPercent) ?? "success"],
          )}
        />
      }
      side="top"
      label={label}
    >
      <ProgressRing value={usedPercent} />
    </SharedTooltipTrigger>
  );
}
