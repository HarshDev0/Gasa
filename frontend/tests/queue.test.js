import { expect, test, vi } from 'vitest';
import { appendSuggestions, restoreOrder } from '../src/recommendations';

vi.mock('../src/api', () => ({ apiFetch: vi.fn() }));
const a = { id: 'a' }, b = { id: 'b' }, c = { id: 'c' };

test('preserves deliberate repeats, excludes duplicate suggestions and keeps rank order', () => {
  const rows = appendSuggestions([a, b, a], [b, c, c, a]);
  expect(rows.map(x => x.id)).toEqual(['a', 'b', 'a', 'c']);
  expect(appendSuggestions(Array(200).fill(a), [c])).toHaveLength(200);
});

test('restores the selected occurrence even when earlier tracks are unavailable', () => {
  const saved = { tracks: ['a', 'missing', 'b', 'a'], current_id: 'a', current_position: 3 };
  const { rows, position } = restoreOrder(saved, [b, a]);
  expect(rows).toEqual([a, b, a]);
  expect(rows[0]).not.toBe(rows[2]);
  expect(position).toBe(2);
  expect(restoreOrder({ ...saved, current_position: null }, [a, b]).position).toBe(0);
});
