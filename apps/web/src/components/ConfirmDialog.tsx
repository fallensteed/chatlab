import { useState } from 'react';
import type { SyntheticEvent, ReactElement, ReactNode } from 'react';
import { FormActions } from './FormActions';
import { Dialog } from './Dialog';
import { TextField } from './TextField';

type ConfirmDialogProps = Readonly<{
  title: string;
  message: string;
  confirmLabel: string;
  /** When set, the person must type this exact text before the danger button works. */
  typedConfirmation?: Readonly<{ text: string; label: string }>;
  isBusy: boolean;
  errorText: string | null;
  onConfirm: () => void;
  onClose: () => void;
  /** Extra fields shown under the message, such as a ban reason. */
  children?: ReactNode;
}>;

/** Destructive confirmation naming the object; the danger button sits on the right. */
export function ConfirmDialog({
  title,
  message,
  confirmLabel,
  typedConfirmation,
  isBusy,
  errorText,
  onConfirm,
  onClose,
  children,
}: ConfirmDialogProps): ReactElement {
  const [typed, setTyped] = useState('');
  const isConfirmed = typedConfirmation === undefined || typed === typedConfirmation.text;

  const submit = (event: SyntheticEvent): void => {
    event.preventDefault();
    if (isConfirmed && !isBusy) onConfirm();
  };

  return (
    <Dialog title={title} onClose={onClose}>
      <form className="form" onSubmit={submit}>
        <p>{message}</p>
        {children}
        {typedConfirmation === undefined ? null : (
          <TextField label={typedConfirmation.label} value={typed} onChange={setTyped} />
        )}
        <FormActions
          submitLabel={confirmLabel}
          submitVariant="danger"
          isSubmitDisabled={!isConfirmed}
          isBusy={isBusy}
          errorText={errorText}
          onCancel={onClose}
        />
      </form>
    </Dialog>
  );
}
