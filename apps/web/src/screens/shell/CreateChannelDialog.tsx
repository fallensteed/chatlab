import { useState } from 'react';
import type { SyntheticEvent, ReactElement } from 'react';
import type { ChannelView } from '@chatlab/contracts';
import { createChannel } from '../../api';
import { FormActions } from '../../components/FormActions';
import { Dialog } from '../../components/Dialog';
import { RadioGroup } from '../../components/RadioGroup';
import { TextField } from '../../components/TextField';
import { useSubmit } from '../../use-submit';
import { shellStrings } from './strings';

type Visibility = ChannelView['visibility'];

const VISIBILITY_OPTIONS = [
  { value: 'public', label: shellStrings.publicChannel },
  { value: 'private', label: shellStrings.privateChannel, hint: shellStrings.privateChannelHint },
] as const;

type CreateChannelDialogProps = Readonly<{
  serverId: string;
  onCreated: (channel: ChannelView) => void;
  onClose: () => void;
}>;

/** Dialog that creates a channel from a name, an optional topic and who may read it. */
export function CreateChannelDialog({
  serverId,
  onCreated,
  onClose,
}: CreateChannelDialogProps): ReactElement {
  const [name, setName] = useState('');
  const [topic, setTopic] = useState('');
  const [visibility, setVisibility] = useState<Visibility>('public');
  const { isBusy, errorText, run } = useSubmit({ CONFLICT: shellStrings.nameTaken });

  const submit = (event: SyntheticEvent): void => {
    event.preventDefault();
    run(
      () => createChannel(serverId, { name: name.trim(), topic: topic.trim(), visibility }),
      onCreated,
    );
  };

  return (
    <Dialog title={shellStrings.addChannel} onClose={onClose}>
      <form className="form" onSubmit={submit}>
        <TextField label={shellStrings.channelName} value={name} onChange={setName} />
        <TextField label={shellStrings.channelTopic} value={topic} onChange={setTopic} />
        <RadioGroup
          legend={shellStrings.channelVisibility}
          options={VISIBILITY_OPTIONS}
          value={visibility}
          onChange={setVisibility}
        />
        <FormActions
          submitLabel={shellStrings.createChannel}
          isSubmitDisabled={name.trim() === ''}
          isBusy={isBusy}
          errorText={errorText}
          onCancel={onClose}
        />
      </form>
    </Dialog>
  );
}
