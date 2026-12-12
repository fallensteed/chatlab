import type { ServerView } from '@chatlab/contracts';
import type { RadioOption } from '../../components/RadioGroup';
import { serverStrings } from './strings';

/** The two server visibilities as radio options, shared by create and settings. */
export const serverVisibilityOptions: readonly RadioOption<ServerView['visibility']>[] = [
  { value: 'public', label: serverStrings.publicLabel, hint: serverStrings.publicHint },
  {
    value: 'invite_only',
    label: serverStrings.inviteOnlyLabel,
    hint: serverStrings.inviteOnlyHint,
  },
];
