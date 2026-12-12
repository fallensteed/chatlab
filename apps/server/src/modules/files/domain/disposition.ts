// Control characters (including CR and LF), quotes, backslashes and everything outside printable ASCII.
const UNSAFE_ASCII_CHARACTERS = /[^\x20-\x7e]|["\\]/g;
// RFC 5987 attr-char leaves these out although encodeURIComponent keeps them.
const RFC_5987_RESERVED = /['()*]/g;

function asciiFilename(filename: string): string {
  return filename.replace(UNSAFE_ASCII_CHARACTERS, '');
}

function encodedFilename(filename: string): string {
  return encodeURIComponent(filename).replace(
    RFC_5987_RESERVED,
    (character) => `%${character.charCodeAt(0).toString(16).toUpperCase()}`,
  );
}

/** Builds the Content-Disposition header: inline only for the inline allow list, else attachment. */
export function contentDisposition(
  filename: string,
  contentType: string,
  inlineTypes: readonly string[],
): string {
  const kind = inlineTypes.includes(contentType.toLowerCase()) ? 'inline' : 'attachment';
  return `${kind}; filename="${asciiFilename(filename)}"; filename*=UTF-8''${encodedFilename(filename)}`;
}
