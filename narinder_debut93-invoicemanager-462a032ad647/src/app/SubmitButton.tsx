"use client";

import { useFormStatus } from "react-dom";
import type { ReactNode } from "react";

/**
 * Submit button that reflects the form's pending state: shows a working
 * label and disables itself while the server action runs. This gives the
 * user feedback on slow actions (upload + AI extraction) and prevents
 * duplicate submissions from double-clicks.
 */
export function SubmitButton({
  children,
  pendingText = "Working…",
  className,
  name,
  value,
}: {
  children: ReactNode;
  pendingText?: string;
  className?: string;
  name?: string;
  value?: string;
}) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={pending} className={className} name={name} value={value} aria-busy={pending}>
      {pending ? (
        <>
          <span className="spinner" aria-hidden /> {pendingText}
        </>
      ) : (
        children
      )}
    </button>
  );
}
