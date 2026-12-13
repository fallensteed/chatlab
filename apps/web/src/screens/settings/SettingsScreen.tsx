import { useState } from 'react';
import type { SyntheticEvent, ReactElement } from 'react';
import { deleteServer, updateServer } from '../../api';
import type { ServerSummary } from '../../api';
import { Button } from '../../components/Button';
import { Tabs } from '../../components/Tabs';
import { FormActions } from '../../components/FormActions';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { NoPermission } from '../../components/NoPermission';
import { RadioGroup } from '../../components/RadioGroup';
import { TextField } from '../../components/TextField';
import { useSubmit } from '../../use-submit';
import { canInvite, canManageServer } from '../shell/roles';
import { serverVisibilityOptions } from '../servers/visibility';
import { serverStrings } from '../servers/strings';
import { ActivityTab } from './ActivityTab';
import { BansTab } from './BansTab';
import { ChannelsTab } from './ChannelsTab';
import { InvitesTab } from './InvitesTab';
import { MembersTab } from './MembersTab';
import {
  activityStrings,
  channelTabStrings,
  inviteTabStrings,
  memberStrings,
  settingsStrings,
} from './strings';

type SettingsScreenProps = Readonly<{
  userId: string;
  server: ServerSummary;
  onChanged: () => void;
  onDeleted: () => void;
}>;

function GeneralForm({
  server,
  onChanged,
}: Pick<SettingsScreenProps, 'server' | 'onChanged'>): ReactElement {
  const [name, setName] = useState(server.name);
  const [visibility, setVisibility] = useState(server.visibility);
  const [isSaved, setIsSaved] = useState(false);
  const { isBusy, errorText, run } = useSubmit();

  const submit = (event: SyntheticEvent): void => {
    event.preventDefault();
    setIsSaved(false);
    run(
      () => updateServer(server.id, { name: name.trim(), visibility }),
      () => {
        setIsSaved(true);
        onChanged();
      },
    );
  };

  return (
    <form className="form" onSubmit={submit}>
      <TextField label={settingsStrings.name} value={name} onChange={setName} maxLength={100} />
      <RadioGroup
        legend={serverStrings.visibilityLegend}
        options={serverVisibilityOptions}
        value={visibility}
        onChange={setVisibility}
      />
      {isSaved ? <p role="status">{settingsStrings.saved}</p> : null}
      <FormActions
        submitLabel={settingsStrings.save}
        isSubmitDisabled={name.trim() === ''}
        isBusy={isBusy}
        errorText={errorText}
      />
    </form>
  );
}

function DeleteSection({
  server,
  onDeleted,
}: Pick<SettingsScreenProps, 'server' | 'onDeleted'>): ReactElement {
  const [isConfirming, setIsConfirming] = useState(false);
  const { isBusy, errorText, run } = useSubmit();
  return (
    <section className="form" aria-labelledby="delete-heading">
      <h3 id="delete-heading">{settingsStrings.deleteSection}</h3>
      <p>{settingsStrings.deleteWarning}</p>
      <Button
        variant="danger"
        onClick={() => {
          setIsConfirming(true);
        }}
      >
        {settingsStrings.deleteConfirm}
      </Button>
      {isConfirming ? (
        <ConfirmDialog
          title={settingsStrings.deleteTitle(server.name)}
          message={settingsStrings.deleteMessage}
          confirmLabel={settingsStrings.deleteConfirm}
          typedConfirmation={{ text: server.name, label: settingsStrings.typeName }}
          isBusy={isBusy}
          errorText={errorText}
          onConfirm={() => {
            run(() => deleteServer(server.id), onDeleted);
          }}
          onClose={() => {
            setIsConfirming(false);
          }}
        />
      ) : null}
    </section>
  );
}

type TabId = 'general' | 'members' | 'channels' | 'invites' | 'bans' | 'activity';

const MANAGER_TABS: readonly Readonly<{ id: TabId; label: string }>[] = [
  { id: 'general', label: settingsStrings.general },
  { id: 'members', label: memberStrings.members },
  { id: 'channels', label: channelTabStrings.channels },
  { id: 'invites', label: inviteTabStrings.invites },
  { id: 'bans', label: memberStrings.bans },
  { id: 'activity', label: activityStrings.activity },
];
const MODERATOR_TABS = MANAGER_TABS.filter((tab) => tab.id === 'invites');

function GeneralTab({
  server,
  onChanged,
  onDeleted,
}: Omit<SettingsScreenProps, 'userId'>): ReactElement {
  return (
    <>
      <GeneralForm key={server.id} server={server} onChanged={onChanged} />
      {server.myRole === 'owner' ? <DeleteSection server={server} onDeleted={onDeleted} /> : null}
    </>
  );
}

function TabContent({
  tab,
  ...props
}: SettingsScreenProps & Readonly<{ tab: TabId }>): ReactElement {
  if (tab === 'members') {
    return <MembersTab server={props.server} userId={props.userId} onLeft={props.onDeleted} />;
  }
  if (tab === 'bans') return <BansTab serverId={props.server.id} />;
  if (tab === 'channels') return <ChannelsTab serverId={props.server.id} />;
  if (tab === 'activity') {
    return <ActivityTab serverId={props.server.id} userId={props.userId} />;
  }
  if (tab === 'invites') {
    return (
      <InvitesTab
        serverId={props.server.id}
        userId={props.userId}
        canRevokeAny={canManageServer(props.server.myRole)}
      />
    );
  }
  return <GeneralTab {...props} />;
}

/** Server settings in tabs for owners and admins; anyone else sees NoPermission. */
export function SettingsScreen(props: SettingsScreenProps): ReactElement {
  const [chosenTab, setTab] = useState<TabId>('general');
  if (!canInvite(props.server.myRole)) {
    return <NoPermission message={settingsStrings.noPermission} />;
  }
  const tabs = canManageServer(props.server.myRole) ? MANAGER_TABS : MODERATOR_TABS;
  const tab = tabs.some((item) => item.id === chosenTab) ? chosenTab : (tabs[0]?.id ?? 'invites');
  return (
    <section aria-labelledby="settings-heading">
      <h2 id="settings-heading">{settingsStrings.title}</h2>
      <Tabs label={memberStrings.tabsLabel} tabs={tabs} selectedId={tab} onSelect={setTab}>
        <TabContent {...props} tab={tab} />
      </Tabs>
    </section>
  );
}
