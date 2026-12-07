import { useId, type ComponentProps, type ReactNode } from "react";

interface FieldProps extends Omit<ComponentProps<"input">, "id" | "className"> {
  label: string;
  aside?: ReactNode; // at the label's right, like the sign-in's "Forgot password?"
  hint?: string; // a quiet line under the box
}

// A label over a 48 px rounded box, the mockups' fields. aria-invalid gives it the wrong-password ring.
export function Field({ label, aside, hint, ...input }: FieldProps) {
  const id = useId();
  const hintId = useId();
  return (
    <div>
      <div className="field-label-row">
        <label htmlFor={id} className="field-label">
          {label}
        </label>
        {aside}
      </div>
      <input id={id} className="field-input" aria-describedby={hint == null ? undefined : hintId} {...input} />
      {hint != null && (
        <p id={hintId} className="field-hint">
          {hint}
        </p>
      )}
    </div>
  );
}
