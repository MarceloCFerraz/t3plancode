import type { OrchestrationV2ShellContextWindow } from "@t3tools/contracts";

const formats = new Map<string, Intl.NumberFormat>();

function formatFraction(value: number, locale: string | undefined): string {
  const key = locale ?? "";
  let format = formats.get(key);
  if (!format) {
    format = new Intl.NumberFormat(locale, { maximumFractionDigits: 1, useGrouping: false });
    formats.set(key, format);
  }
  return format.format(value);
}

/**
 * The tokens a thread can use before it compacts: the limit set in Settings, else the one its
 * provider reported, and never more than the model holds.
 */
export function contextTokenLimit(
  contextWindow: OrchestrationV2ShellContextWindow,
  autoCompactSetting: number | null,
): number {
  const { maxTokens, autoCompactWindow } = contextWindow;
  return Math.min(maxTokens, autoCompactSetting ?? autoCompactWindow ?? maxTokens);
}

/** The colour a context window meter takes as it fills up, or null while there is plenty of room. */
export function contextWindowTone(usedPercent: number): "error" | "warning" | null {
  if (usedPercent >= 90) return "error";
  if (usedPercent >= 80) return "warning";
  return null;
}

// Callers pass `useFormattingLocale()` so the React Compiler re-formats on a language switch.
export function formatContextWindowTokens(
  value: number | null,
  locale: string | undefined,
): string {
  if (value === null || !Number.isFinite(value)) {
    return "0";
  }
  if (value < 1_000) {
    return `${Math.round(value)}`;
  }
  if (value < 10_000) {
    return `${formatFraction(Math.round(value / 100) / 10, locale)}k`;
  }
  if (value < 999_500) {
    return `${Math.round(value / 1_000)}k`;
  }
  return `${formatFraction(Math.round(value / 100_000) / 10, locale)}m`;
}
