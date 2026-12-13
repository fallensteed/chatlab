import { useState } from 'react';
import type { ReactElement, SyntheticEvent } from 'react';
import { inviteCreateRequestSchema } from '@chatlab/contracts';
import { createInvite } from '../../api';
import { Button } from '../../components/Button';
import { Dialog } from '../../components/Dialog';
import { FormActions } from '../../components/FormActions';
import { TextField } from '../../components/TextField';
import { strings } from '../../strings';
import { useSubmit } from '../../use-submit';
import { InviteLinkBox } from '../servers/InvitePeopleDialog';
import { inviteLinkFor } from '../servers/invite-code';
import { inviteTabStrings as text } from './strings';

const DEFAULT_HOURS = '168';
const WHOLE_NUMBER = /^\d+$/;

/** The request the two fields describe, or null when the contract would reject it. */
function inviteRequestFrom(maxUses: string, hours: string) {
  const isNumber = (value: string): boolean => WHOLE_NUMBER.test(value.trim());
  if (!isNumber(hours) || (maxUses.trim() !== '' && !isNumber(maxUses))) return null;
  const parsed = inviteCreateRequestSchema.safeParse({
    maxUses: maxUses.trim() === '' ? null : Number(maxUses),
    expiresInHours: Number(hours),
  });
  return parsed.success ? parsed.data : null;
}

type LimitsFormProps = Readonly<{
  serverId: string;
  onCreated: (link: string) => void;
  onClose: () => void;
}>;

function LimitsForm({ serverId, onCreated, onClose }: LimitsFormProps): ReactElement {
  const [maxUses, setMaxUses] = useState('');
  const [hours, setHours] = useState(DEFAULT_HOURS);
  const { isBusy, errorText, run } = useSubmit();
  const request = inviteRequestFrom(maxUses, hours);

  const submit = (event: SyntheticEvent): void => {
    event.preventDefault();
    if (request === null) return;
    run(
      () => createInvite(serverId, request),
      (invite) => {
        onCreated(inviteLinkFor(window.location.origin, invite.code));
      },
    );
  };

  return (
    <form className="form" onSubmit={submit}>
      <TextField
        label={text.maxUsesLabel}
        hint={text.maxUsesHint}
        value={maxUses}
        onChange={setMaxUses}
      />
      <TextField label={text.hoursLabel} hint={text.hoursHint} value={hours} onChange={setHours} />
      <FormActions
        submitLabel={text.create}
        isSubmitDisabled={request === null}
        isBusy={isBusy}
        errorText={errorText}
        onCancel={onClose}
      />
    </form>
  );
}

type InviteCreateDialogProps = Readonly<{
  serverId: string;
  onCreated: () => void;
  onClose: () => void;
}>;

/** Asks for the limits, creates the invite and then shows its link once. */
export function InviteCreateDialog({
  serverId,
  onCreated,
  onClose,
}: InviteCreateDialogProps): ReactElement {
  const [link, setLink] = useState<string | null>(null);
  return (
    <Dialog title={text.create} onClose={onClose}>
      {link === null ? (
        <LimitsForm
          serverId={serverId}
          onClose={onClose}
          onCreated={(newLink) => {
            setLink(newLink);
            onCreated();
          }}
        />
      ) : (
        <div className="form">
          <InviteLinkBox link={link} />
          <div className="form-actions">
            <Button onClick={onClose}>{strings.close}</Button>
          </div>
        </div>
      )}
    </Dialog>
  );
}
