import { useState } from 'react';
import type { SyntheticEvent, ReactElement } from 'react';
import { acceptInvite } from '../../api';
import { FormActions } from '../../components/FormActions';
import { Dialog } from '../../components/Dialog';
import { TextField } from '../../components/TextField';
import { useSubmit } from '../../use-submit';
import { inviteCodeFrom } from './invite-code';
import { serverStrings } from './strings';

type JoinInviteDialogProps = Readonly<{
  onJoined: (serverId: string) => void;
  onClose: () => void;
}>;

/** Dialog where a pasted invite link or code joins a server. */
export function JoinInviteDialog({ onJoined, onClose }: JoinInviteDialogProps): ReactElement {
  const [text, setText] = useState('');
  const { isBusy, errorText, run } = useSubmit();
  const code = inviteCodeFrom(text);

  const submit = (event: SyntheticEvent): void => {
    event.preventDefault();
    run(
      () => acceptInvite(code),
      (accepted) => {
        onJoined(accepted.server.id);
      },
    );
  };

  return (
    <Dialog title={serverStrings.inviteTitle} onClose={onClose}>
      <form className="form" onSubmit={submit}>
        <TextField
          label={serverStrings.inviteField}
          hint={serverStrings.inviteHint}
          value={text}
          onChange={setText}
        />
        <FormActions
          submitLabel={serverStrings.joinServer}
          isSubmitDisabled={code === ''}
          isBusy={isBusy}
          errorText={errorText}
          onCancel={onClose}
        />
      </form>
    </Dialog>
  );
}
