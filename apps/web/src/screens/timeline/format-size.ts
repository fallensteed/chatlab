const UNITS = ['B', 'KB', 'MB', 'GB'] as const;
const STEP = 1024;

/** Writes a byte count the way people read it, such as "1.5 MB". */
export function formatSize(bytes: number): string {
  let value = bytes;
  let unit = 0;
  while (value >= STEP && unit < UNITS.length - 1) {
    value /= STEP;
    unit += 1;
  }
  const shown = unit === 0 || value >= 10 ? Math.round(value) : Math.round(value * 10) / 10;
  return `${String(shown)} ${UNITS[unit] ?? 'B'}`;
}
