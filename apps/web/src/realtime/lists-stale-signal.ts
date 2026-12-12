type Listener = () => void;

/** A set of listeners that can all be called at once. */
function createSignal(): Readonly<{
  listen: (listener: Listener) => () => void;
  announce: () => void;
}> {
  const listeners = new Set<Listener>();
  return {
    listen: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    announce: () => {
      listeners.forEach((listener) => {
        listener();
      });
    },
  };
}

const listsStale = createSignal();
const membersStale = createSignal();

/** Calls `listener` whenever server lists (servers, channels, unread counts) may be stale; returns the way to stop. */
export const onListsStale = listsStale.listen;

/** Tells every listener that the lists may be stale. */
export const announceListsStale = listsStale.announce;

/** Calls `listener` whenever the member or ban tables may be stale; returns the way to stop. */
export const onMembersStale = membersStale.listen;

/** Tells every listener that the member or ban tables may be stale. */
export const announceMembersStale = membersStale.announce;
