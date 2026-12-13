import { useState } from 'react';
import type { ReactElement } from 'react';
import { createInvite } from '../../api';
import { Button } from '../../components/Button';
import { Dialog } from '../../components/Dialog';
import { strings } from '../../strings';
import { useSubmit } from '../../use-submit';
import { inviteLinkFor } from './invite-code';
import { serverStrings } from './strings';

type InvitePeopleDialogProps = Readonly<{ serverId: string; onClose: () => void }>;

/** The once-only link in a read-only field with a Copy button; copying uses the clipboard on click. */
export function InviteLinkBox({ link }: Readonly<{ link: string }>): ReactElement {
  const [copyNote, setCopyNote] = useState<string | null>(null);
  const copy = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(link);
      setCopyNote(serverStrings.copied);
    } catch {
      setCopyNote(serverStrings.copyFailed);
    }
  };
  return (
    <>
      <div className="field">
        <label htmlFor="invite-link">{serverStrings.inviteLinkLabel}</label>
        <input id="invite-link" type="text" readOnly value={link} />
        <small>{serverStrings.shownOnce}</small>
      </div>
      <Button onClick={() => void copy()}>{serverStrings.copyLink}</Button>
      {copyNote === null ? null : <p role="status">{copyNote}</p>}
    </>
  );
}

/** Creates an invite and shows its link once; the code lives only in this component's memory. */
export function InvitePeopleDialog({ serverId, onClose }: InvitePeopleDialogProps): ReactElement {
  const [link, setLink] = useState<string | null>(null);
  const { isBusy, errorText, run } = useSubmit();

  const create = (): void => {
    run(
      () => createInvite(serverId),
      (invite) => {
        setLink(inviteLinkFor(window.location.origin, invite.code));
      },
    );
  };

  return (
    <Dialog title={serverStrings.invitePeopleTitle} onClose={onClose}>
      <div className="form">
        {link === null ? (
          <Button variant="primary" disabled={isBusy} aria-busy={isBusy} onClick={create}>
            {serverStrings.createInviteLink}
          </Button>
        ) : (
          <InviteLinkBox link={link} />
        )}
        {errorText === null ? null : <p role="alert">{errorText}</p>}
        <div className="form-actions">
          <Button onClick={onClose}>{strings.close}</Button>
        </div>
      </div>
    </Dialog>
  );
}
