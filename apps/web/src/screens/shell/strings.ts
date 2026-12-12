/** Text of the shell: server rail, channel list and the add-channel dialog. */
export const shellStrings = {
  serverRailLoading: 'Loading servers',
  channelsLoading: 'Loading channels',
  loadChannelsFailed: 'The channels did not load.',
  noChannels: 'No channels yet. An admin will add some.',
  noChannelsYet: 'No channels yet.',
  createFirstChannel: 'Create the first channel',
  channelList: 'Channel list',
  addChannel: 'Add channel',
  unread: 'unread',
  chooseServer: 'Choose a server to see its channels.',
  noAccess: 'You no longer have access to this server',
  backToServers: 'Back to your servers',
  channelName: 'Name',
  channelTopic: 'Topic',
  channelVisibility: 'Who can read it',
  publicChannel: 'Everyone in the server',
  privateChannel: 'Only people I add',
  privateChannelHint:
    'You cannot change this later. Owners and admins see the channel only when added.',
  nameTaken: 'That name is taken (names are shared by public and private channels).',
  createChannel: 'Create channel',
} as const;
