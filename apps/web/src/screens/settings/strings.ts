/** Text of the server settings screen (General tab). */
export const settingsStrings = {
  title: 'Server settings',
  general: 'General',
  noPermission: 'Only owners and admins can change server settings',
  name: 'Server name',
  save: 'Save changes',
  saved: 'Saved',
  deleteSection: 'Delete server',
  deleteWarning: 'Deleting removes the server, its channels, messages and files for everyone.',
  deleteTitle: (name: string): string => `Delete ${name}?`,
  deleteMessage: 'This cannot be undone. Type the server name to confirm.',
  deleteConfirm: 'Delete server',
  typeName: 'Type the server name',
} as const;
