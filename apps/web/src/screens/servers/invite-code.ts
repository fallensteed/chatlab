const CODE_MARKER = 'code=';

/** The invite code from pasted text: the part after `code=` in a link, else the text itself. */
export function inviteCodeFrom(text: string): string {
  const trimmed = text.trim();
  const at = trimmed.indexOf(CODE_MARKER);
  return at === -1 ? trimmed : trimmed.slice(at + CODE_MARKER.length);
}

/** The shareable link for an invite code; the code sits in the fragment so logs never see it. */
export function inviteLinkFor(origin: string, code: string): string {
  return `${origin}/invite#code=${code}`;
}
