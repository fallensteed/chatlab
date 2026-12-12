import { describe, expect, it } from 'vitest';
import { reorderPositions } from '../../../src/modules/channels/domain/order';

const visible = [
  { id: 'a', position: 0 },
  { id: 'b', position: 2 },
  { id: 'c', position: 5 },
];

describe('reorderPositions', () => {
  it('hands the held positions to the channels in the requested order', () => {
    expect(reorderPositions(visible, ['c', 'a', 'b'])).toEqual([
      { id: 'c', position: 0 },
      { id: 'a', position: 2 },
      { id: 'b', position: 5 },
    ]);
  });

  it('never assigns a position the caller does not hold, so hidden channels keep theirs', () => {
    const placed = reorderPositions(visible, ['b', 'c', 'a']);
    expect(placed?.map((item) => item.position)).toEqual([0, 2, 5]);
  });

  it.each([
    ['a missing id', ['a', 'b']],
    ['an extra id', ['a', 'b', 'c', 'd']],
    ['an unknown id in place of a visible one', ['a', 'b', 'x']],
    ['a repeated id', ['a', 'a', 'b']],
  ])('refuses %s', (_name, requested) => {
    expect(reorderPositions(visible, requested)).toBeNull();
  });
});
