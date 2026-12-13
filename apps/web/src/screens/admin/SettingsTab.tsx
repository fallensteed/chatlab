import { useState } from 'react';
import type { ReactElement, SyntheticEvent } from 'react';
import type { AppSettingsReadResponse } from '@chatlab/contracts';
import { fetchAppSettings, updateAppSettings } from '../../api';
import { ErrorState } from '../../components/ErrorState';
import { FormActions } from '../../components/FormActions';
import { RadioGroup } from '../../components/RadioGroup';
import type { RadioOption } from '../../components/RadioGroup';
import { Skeleton } from '../../components/Skeleton';
import { messageFor } from '../../strings';
import { useLoad } from '../../use-load';
import { useSubmit } from '../../use-submit';
import { appSettingsStrings as text } from './strings';

type Policy = AppSettingsReadResponse['serverCreation'];

const POLICY_OPTIONS: readonly RadioOption<Policy>[] = [
  { value: 'everyone', label: text.everyone },
  { value: 'app_admins', label: text.appAdmins },
];

function SettingsForm({ saved }: Readonly<{ saved: Policy }>): ReactElement {
  const [policy, setPolicy] = useState<Policy>(saved);
  const [isSaved, setIsSaved] = useState(false);
  const { isBusy, errorText, run } = useSubmit();
  const submit = (event: SyntheticEvent): void => {
    event.preventDefault();
    setIsSaved(false);
    run(
      () => updateAppSettings({ serverCreation: policy }),
      (answer) => {
        setPolicy(answer.serverCreation);
        setIsSaved(true);
      },
    );
  };
  return (
    <form className="form" onSubmit={submit}>
      <RadioGroup
        legend={text.legend}
        options={POLICY_OPTIONS}
        value={policy}
        onChange={setPolicy}
      />
      {isSaved ? <p role="status">{text.saved}</p> : null}
      <FormActions
        submitLabel={text.save}
        isSubmitDisabled={false}
        isBusy={isBusy}
        errorText={errorText}
      />
    </form>
  );
}

/** The app-wide setting for who may create servers. */
export function SettingsTab(): ReactElement {
  const { state, reload } = useLoad(fetchAppSettings, 'admin:settings');
  if (state.status === 'loading') return <Skeleton label={text.loading} />;
  if (state.status === 'error') {
    return (
      <ErrorState message={messageFor(state.code)} requestId={state.requestId} onRetry={reload} />
    );
  }
  return <SettingsForm saved={state.data.serverCreation} />;
}
