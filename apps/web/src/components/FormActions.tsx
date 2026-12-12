import type { ReactElement } from 'react';
import { strings } from '../strings';
import { Button } from './Button';
import type { ButtonVariant } from './Button';

type FormActionsProps = Readonly<{
  submitLabel: string;
  submitVariant?: ButtonVariant;
  isSubmitDisabled: boolean;
  isBusy: boolean;
  errorText: string | null;
  /** Without a cancel handler the form shows only the submit button (inline forms). */
  onCancel?: () => void;
}>;

/** Footer of a form: the plain-words error, Cancel on the left and the submit button on the right. */
export function FormActions({
  submitLabel,
  submitVariant = 'primary',
  isSubmitDisabled,
  isBusy,
  errorText,
  onCancel,
}: FormActionsProps): ReactElement {
  return (
    <>
      {errorText === null ? null : <p role="alert">{errorText}</p>}
      <div className="form-actions">
        {onCancel === undefined ? null : <Button onClick={onCancel}>{strings.cancel}</Button>}
        <Button
          type="submit"
          variant={submitVariant}
          disabled={isSubmitDisabled || isBusy}
          aria-busy={isBusy}
        >
          {submitLabel}
        </Button>
      </div>
    </>
  );
}
