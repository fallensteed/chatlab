import { describe, expect, it } from 'vitest';
import { contentDisposition } from '../../../src/modules/files/domain/disposition';

const inlineTypes = ['image/png'];

describe('contentDisposition', () => {
  it('serves an inline image type inline', () => {
    expect(contentDisposition('cat.png', 'image/png', inlineTypes)).toBe(
      `inline; filename="cat.png"; filename*=UTF-8''cat.png`,
    );
  });

  it('serves a PDF as attachment', () => {
    expect(contentDisposition('a.pdf', 'application/pdf', inlineTypes)).toMatch(/^attachment; /);
  });

  it('strips quotes, backslashes, control characters and CR/LF from the ASCII name', () => {
    const header = contentDisposition('a"b\\c\r\nd\u0001.txt', 'text/plain', inlineTypes);
    expect(header).toContain('filename="abcd.txt"');
    expect(header).not.toMatch(/[\r\n]/);
  });

  it('percent-encodes non-ASCII names and keeps an ASCII fallback', () => {
    const header = contentDisposition("Grüße (1)'*.png", 'image/png', inlineTypes);
    expect(header).toContain(`filename="Gre (1)'*.png"`);
    expect(header).toContain(`filename*=UTF-8''Gr%C3%BC%C3%9Fe%20%281%29%27%2A.png`);
  });
});
