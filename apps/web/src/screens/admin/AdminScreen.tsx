import { useState } from 'react';
import type { ReactElement } from 'react';
import { NoPermission } from '../../components/NoPermission';
import { Tabs } from '../../components/Tabs';
import { AppActivityTab } from './AppActivityTab';
import { ServersTab } from './ServersTab';
import { SettingsTab } from './SettingsTab';
import { UsersTab } from './UsersTab';
import { adminStrings } from './strings';

type TabId = 'users' | 'servers' | 'settings' | 'activity';

const TABS: readonly Readonly<{ id: TabId; label: string }>[] = [
  { id: 'users', label: adminStrings.users },
  { id: 'servers', label: adminStrings.servers },
  { id: 'settings', label: adminStrings.settings },
  { id: 'activity', label: adminStrings.activity },
];

function TabContent({ tab, userId }: Readonly<{ tab: TabId; userId: string }>): ReactElement {
  if (tab === 'servers') return <ServersTab />;
  if (tab === 'settings') return <SettingsTab />;
  if (tab === 'activity') return <AppActivityTab userId={userId} />;
  return <UsersTab userId={userId} />;
}

type AdminScreenProps = Readonly<{ userId: string; isAppAdmin: boolean }>;

/** App-wide administration in tabs; anyone who is not an app admin sees NoPermission. */
export function AdminScreen({ userId, isAppAdmin }: AdminScreenProps): ReactElement {
  const [tab, setTab] = useState<TabId>('users');
  if (!isAppAdmin) return <NoPermission message={adminStrings.noPermission} />;
  return (
    <section aria-labelledby="admin-heading">
      <h2 id="admin-heading">{adminStrings.title}</h2>
      <Tabs label={adminStrings.tabsLabel} tabs={TABS} selectedId={tab} onSelect={setTab}>
        <TabContent tab={tab} userId={userId} />
      </Tabs>
    </section>
  );
}
