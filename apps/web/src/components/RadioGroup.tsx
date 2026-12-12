import { useId } from 'react';
import type { ReactElement } from 'react';

export type RadioOption<Value extends string> = Readonly<{
  value: Value;
  label: string;
  hint?: string;
}>;

type RadioGroupProps<Value extends string> = Readonly<{
  legend: string;
  options: readonly RadioOption<Value>[];
  value: Value;
  onChange: (value: Value) => void;
}>;

/** A fieldset of radio buttons; each option may carry a hint linked by `aria-describedby`. */
export function RadioGroup<Value extends string>({
  legend,
  options,
  value,
  onChange,
}: RadioGroupProps<Value>): ReactElement {
  const name = useId();
  return (
    <fieldset className="field">
      <legend>{legend}</legend>
      {options.map((option) => (
        <div key={option.value} className="radio">
          <label>
            <input
              type="radio"
              name={name}
              checked={option.value === value}
              aria-describedby={option.hint === undefined ? undefined : `${name}-${option.value}`}
              onChange={() => {
                onChange(option.value);
              }}
            />
            {option.label}
          </label>
          {option.hint === undefined ? null : (
            <small id={`${name}-${option.value}`}>{option.hint}</small>
          )}
        </div>
      ))}
    </fieldset>
  );
}
