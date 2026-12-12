import type { ReactElement } from 'react';
import { leaveServer } from '../../api';
import type { ServerSummary } from '../../api';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { useSubmit } from '../../use-submit';
import { serverStrings } from './strings';

type LeaveServerDialogProps = Readonly<{
  server: ServerSummary;
  onLeft: () => void;
  onClose: () => void;
}>;

/** Confirms leaving; `LAST_OWNER` is answered in words ("Choose another owner first"). */
export function LeaveServerDialog({
  server,
  onLeft,
  onClose,
}: LeaveServerDialogProps): ReactElement {
  const { isBusy, errorText, run } = useSubmit();
  return (
    <ConfirmDialog
      title={serverStrings.leaveTitle(server.name)}
      message={serverStrings.leaveMessage}
      confirmLabel={serverStrings.leaveServer}
      isBusy={isBusy}
      errorText={errorText}
      onConfirm={() => {
        run(() => leaveServer(server.id), onLeft);
      }}
      onClose={onClose}
    />
  );
}
