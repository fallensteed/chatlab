import { useState } from 'react';
import type { SyntheticEvent, ReactElement } from 'react';
import { createServer } from '../../api';
import type { ServerSummary } from '../../api';
import { FormActions } from '../../components/FormActions';
import { Dialog } from '../../components/Dialog';
import { RadioGroup } from '../../components/RadioGroup';
import { TextField } from '../../components/TextField';
import { useSubmit } from '../../use-submit';
import { serverStrings } from './strings';
import { serverVisibilityOptions } from './visibility';

type CreateServerDialogProps = Readonly<{
  onCreated: (server: ServerSummary) => void;
  onClose: () => void;
}>;

/** Dialog that creates a server from a name and a visibility. */
export function CreateServerDialog({ onCreated, onClose }: CreateServerDialogProps): ReactElement {
  const [name, setName] = useState('');
  const [visibility, setVisibility] = useState<'public' | 'invite_only'>('invite_only');
  const { isBusy, errorText, run } = useSubmit();

  const submit = (event: SyntheticEvent): void => {
    event.preventDefault();
    run(() => createServer({ name: name.trim(), visibility }), onCreated);
  };

  return (
    <Dialog title={serverStrings.createServer} onClose={onClose}>
      <form className="form" onSubmit={submit}>
        <TextField
          label={serverStrings.serverName}
          value={name}
          onChange={setName}
          maxLength={100}
        />
        <RadioGroup
          legend={serverStrings.visibilityLegend}
          options={serverVisibilityOptions}
          value={visibility}
          onChange={setVisibility}
        />
        <FormActions
          submitLabel={serverStrings.create}
          isSubmitDisabled={name.trim() === ''}
          isBusy={isBusy}
          errorText={errorText}
          onCancel={onClose}
        />
      </form>
    </Dialog>
  );
}
