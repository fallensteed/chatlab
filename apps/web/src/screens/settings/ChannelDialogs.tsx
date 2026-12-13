import { useState } from 'react';
import type { ReactElement, SyntheticEvent } from 'react';
import type { ChannelView } from '@chatlab/contracts';
import { deleteChannel, updateChannel } from '../../api';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { Dialog } from '../../components/Dialog';
import { FormActions } from '../../components/FormActions';
import { TextField } from '../../components/TextField';
import { useSubmit } from '../../use-submit';
import type { Guard } from './MemberDialogs';
import { channelTabStrings as text } from './strings';

type DialogProps = Readonly<{
  channel: ChannelView;
  guard: Guard;
  onDone: () => void;
  onClose: () => void;
}>;

type TextFieldKind = 'name' | 'topic';

const FIELD_TEXT = {
  name: { label: text.nameLabel, title: text.renameTitle, maxLength: 100 },
  topic: { label: text.topicLabel, title: text.topicTitle, maxLength: 500 },
} as const;

/** One field of a channel, saved on its own: its name or its topic. */
export function ChannelTextDialog({
  kind,
  channel,
  guard,
  onDone,
  onClose,
}: DialogProps & Readonly<{ kind: TextFieldKind }>): ReactElement {
  const [value, setValue] = useState(channel[kind]);
  const { isBusy, errorText, run } = useSubmit();
  const field = FIELD_TEXT[kind];
  const trimmed = value.trim();

  const submit = (event: SyntheticEvent): void => {
    event.preventDefault();
    run(
      guard(() => updateChannel(channel.id, { [kind]: trimmed })),
      onDone,
    );
  };

  return (
    <Dialog title={field.title(channel.name)} onClose={onClose}>
      <form className="form" onSubmit={submit}>
        <TextField
          label={field.label}
          value={value}
          onChange={setValue}
          maxLength={field.maxLength}
        />
        <FormActions
          submitLabel={text.save}
          isSubmitDisabled={kind === 'name' && trimmed === ''}
          isBusy={isBusy}
          errorText={errorText}
          onCancel={onClose}
        />
      </form>
    </Dialog>
  );
}

/** Asks before deleting a channel and says its messages and files go too. */
export function DeleteChannelDialog({
  channel,
  guard,
  onDone,
  onClose,
}: DialogProps): ReactElement {
  const { isBusy, errorText, run } = useSubmit();
  return (
    <ConfirmDialog
      title={text.deleteTitle(channel.name)}
      message={text.deleteMessage}
      confirmLabel={text.deleteConfirm}
      isBusy={isBusy}
      errorText={errorText}
      onConfirm={() => {
        run(
          guard(() => deleteChannel(channel.id)),
          onDone,
        );
      }}
      onClose={onClose}
    />
  );
}
