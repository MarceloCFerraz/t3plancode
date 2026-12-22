import type { OrchestrationV2ShellContextWindow } from "@t3tools/contracts";
import { formatTokens } from "@t3tools/shared/usageFormat";
import { useGT } from "gt-react";

import { useFormattingLocale } from "../../i18n/I18nProvider";
import { contextTokenLimit, contextWindowTone } from "../../lib/contextWindow";
import { cn } from "../../lib/utils";
import { ProgressRing } from "../ui/progress-ring";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";

const HOVER_CLASS_NAME = {
  success: "hover:text-success",
  warning: "hover:text-warning",
  error: "hover:text-error",
} as const;

/**
 * How close a thread is to its auto-compact limit, or to the model's own size without one: gray
 * like the time beside it, coloured while hovered. Past the limit the ring stays full.
 */
export function SidebarContextRing(props: {
  readonly contextWindow: OrchestrationV2ShellContextWindow;
  readonly autoCompactWindow: number | undefined;
}) {
  const gt = useGT();
  const locale = useFormattingLocale();
  const { usedTokens, maxTokens } = props.contextWindow;
  const limit = contextTokenLimit(maxTokens, props.autoCompactWindow);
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
