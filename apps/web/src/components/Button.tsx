import type { ButtonHTMLAttributes, ReactElement } from 'react';

export type ButtonVariant = 'primary' | 'secondary' | 'danger' | 'quiet';

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & { variant?: ButtonVariant };

/** A real button in one of the four token-styled variants. */
export function Button({
  variant = 'secondary',
  type = 'button',
  ...rest
}: ButtonProps): ReactElement {
  return <button type={type} className={`button button-${variant}`} {...rest} />;
}
