const RADIUS = 9.75;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

/** A ring filled clockwise from the top to `value` percent, drawn in the current text colour. */
export function ProgressRing(props: { readonly value: number }) {
  const value = Math.max(0, Math.min(100, props.value));
  return (
    <svg
      aria-hidden
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="3.5"
      className="size-3 shrink-0 -rotate-90"
    >
      <circle cx="12" cy="12" r={RADIUS} strokeOpacity="0.3" />
      {value > 0 ? (
        <circle
          cx="12"
          cy="12"
          r={RADIUS}
          strokeDasharray={CIRCUMFERENCE}
          strokeDashoffset={CIRCUMFERENCE * (1 - value / 100)}
        />
      ) : null}
    </svg>
  );
}
