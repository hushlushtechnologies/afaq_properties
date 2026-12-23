import type { Ref } from "react";

/**
 * Anti-spam field that visitors never see or reach. Bots that fill in every
 * input give themselves away.
 */
export function HoneypotField({ ref }: { ref: Ref<HTMLInputElement> }) {
  return (
    <div aria-hidden="true" className="sr-only">
      <input
        ref={ref}
        type="text"
        name="hp_field"
        tabIndex={-1}
        autoComplete="off"
      />
    </div>
  );
}
