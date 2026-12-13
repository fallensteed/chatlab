/** Text of the app admin screens (`/admin`), in one place for translation. */
export const adminStrings = {
  title: 'App admin',
  accountMenu: 'Account menu',
  menuEntry: 'App admin',
  noPermission: 'This area is for app admins',
  tabsLabel: 'App admin sections',
  users: 'Users',
  servers: 'Servers',
  settings: 'Settings',
  activity: 'Activity',
  active: 'Active',
  disabled: 'Disabled',
  appAdminFlag: 'App admin',
  actionsColumn: 'Actions',
  askAnotherAdmin: 'Ask another app admin',
} as const;

/** Text of the Users tab. */
export const userTabStrings = {
  caption: 'People on this app',
  loading: 'Loading users',
  empty: 'No users yet.',
  nameColumn: 'Name',
  emailColumn: 'Email',
  statusColumn: 'Status',
  roleColumn: 'Role',
  noEmail: 'No email',
  you: '(you)',
  disable: 'Disable',
  enable: 'Enable',
  disableUser: (name: string): string => `Disable ${name}`,
  enableUser: (name: string): string => `Enable ${name}`,
  disableTitle: (name: string): string => `Disable ${name}?`,
  disableMessage: 'Disabling signs the person out everywhere.',
  disableConfirm: 'Disable user',
} as const;

/** Text of the Servers tab. */
export const serverTabStrings = {
  caption: 'Servers on this app',
  loading: 'Loading servers',
  empty: 'No servers. They appear here when someone creates one.',
  nameColumn: 'Name',
  statusColumn: 'Status',
  membersColumn: 'Members',
  disable: 'Disable',
  enable: 'Enable',
  delete: 'Delete',
  disableServer: (name: string): string => `Disable ${name}`,
  enableServer: (name: string): string => `Enable ${name}`,
  deleteServer: (name: string): string => `Delete ${name}`,
  disableTitle: (name: string): string => `Disable ${name}?`,
  disableMessage: 'Nobody can use the server while it is disabled. Its data is kept.',
  disableConfirm: 'Disable server',
  deleteTitle: (name: string): string => `Delete ${name}?`,
  deleteMessage:
    'This removes the server, its channels, messages and files for everyone. It cannot be undone. Type the server name to confirm.',
  deleteConfirm: 'Delete server',
  typeName: 'Type the server name',
} as const;

/** Text of the Settings and Activity tabs. */
export const appSettingsStrings = {
  loading: 'Loading settings',
  legend: 'Who can create servers',
  everyone: 'Everyone',
  appAdmins: 'App admins only',
  save: 'Save changes',
  saved: 'Saved',
} as const;

export const appActivityStrings = {
  caption: 'App activity',
  loading: 'Loading activity',
  empty: 'No activity yet. Admin actions appear here.',
} as const;
