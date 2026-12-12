import { useState } from 'react';
import type { SyntheticEvent, ReactElement } from 'react';
import type { MemberRole, MemberView } from '@chatlab/contracts';
import { banMember, changeMemberRole, removeMember } from '../../api';
import type { ApiResult } from '../../api';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { Dialog } from '../../components/Dialog';
import { FormActions } from '../../components/FormActions';
import { RadioGroup } from '../../components/RadioGroup';
import type { RadioOption } from '../../components/RadioGroup';
import { TextField } from '../../components/TextField';
import { useSubmit } from '../../use-submit';
import { assignableRoles } from './member-rules';
import { memberStrings } from './strings';

const BAN_REASON_MAX = 500;

/** Turns a write into one that treats FORBIDDEN as "close, toast, refetch". */
export type Guard = <Data>(call: () => Promise<ApiResult<Data>>) => () => Promise<ApiResult<Data>>;

type MemberDialogProps = Readonly<{
  serverId: string;
  member: MemberView;
  guard: Guard;
  onDone: () => void;
  onClose: () => void;
}>;

/** Confirms removing a member. */
export function RemoveDialog({
  serverId,
  member,
  guard,
  onDone,
  onClose,
}: MemberDialogProps): ReactElement {
  const { isBusy, errorText, run } = useSubmit();
  return (
    <ConfirmDialog
      title={memberStrings.removeTitle(member.displayName)}
      message={memberStrings.removeMessage}
      confirmLabel={memberStrings.removeConfirm}
      isBusy={isBusy}
      errorText={errorText}
      onConfirm={() => {
        run(
          guard(() => removeMember(serverId, member.userId)),
          onDone,
        );
      }}
      onClose={onClose}
    />
  );
}

/** Confirms banning a member, with an optional reason. */
export function BanDialog({
  serverId,
  member,
  guard,
  onDone,
  onClose,
}: MemberDialogProps): ReactElement {
  const [reason, setReason] = useState('');
  const { isBusy, errorText, run } = useSubmit();
  return (
    <ConfirmDialog
      title={memberStrings.banTitle(member.displayName)}
      message={memberStrings.banMessage}
      confirmLabel={memberStrings.banConfirm}
      isBusy={isBusy}
      errorText={errorText}
      onConfirm={() => {
        run(
          guard(() => banMember(serverId, member.userId, reason.trim())),
          onDone,
        );
      }}
      onClose={onClose}
    >
      <TextField
        label={memberStrings.banReason}
        value={reason}
        onChange={setReason}
        maxLength={BAN_REASON_MAX}
      />
    </ConfirmDialog>
  );
}

const roleOptions = (callerRole: MemberRole): readonly RadioOption<MemberRole>[] =>
  assignableRoles(callerRole).map((role) => ({
    value: role,
    label: memberStrings.roleLabels[role],
  }));

/** Chooses a new role from the roles the caller may grant. */
export function RoleDialog({
  serverId,
  member,
  callerRole,
  guard,
  onDone,
  onClose,
}: MemberDialogProps & Readonly<{ callerRole: MemberRole }>): ReactElement {
  const options = roleOptions(callerRole);
  const [role, setRole] = useState<MemberRole>(member.role);
  const { isBusy, errorText, run } = useSubmit();
  const submit = (event: SyntheticEvent): void => {
    event.preventDefault();
    run(
      guard(() => changeMemberRole(serverId, member.userId, role)),
      onDone,
    );
  };
  return (
    <Dialog title={memberStrings.changeRole} onClose={onClose}>
      <form className="form" onSubmit={submit}>
        <RadioGroup
          legend={memberStrings.roleLegend}
          options={options}
          value={role}
          onChange={setRole}
        />
        <FormActions
          submitLabel={memberStrings.changeRole}
          isSubmitDisabled={role === member.role}
          isBusy={isBusy}
          errorText={errorText}
          onCancel={onClose}
        />
      </form>
    </Dialog>
  );
}
