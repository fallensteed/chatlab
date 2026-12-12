import { useId } from 'react';
import type { ReactElement } from 'react';

type TextFieldProps = Readonly<{
  label: string;
  value: string;
  onChange: (value: string) => void;
  hint?: string;
  maxLength?: number;
}>;

/** A text input with its label always visible and the hint linked by `aria-describedby`. */
export function TextField({
  label,
  value,
  onChange,
  hint,
  maxLength,
}: TextFieldProps): ReactElement {
  const id = useId();
  const hintId = `${id}-hint`;
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        type="text"
        value={value}
        maxLength={maxLength}
        aria-describedby={hint === undefined ? undefined : hintId}
        onChange={(event) => {
          onChange(event.target.value);
        }}
      />
      {hint === undefined ? null : <small id={hintId}>{hint}</small>}
    </div>
  );
}
