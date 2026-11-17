/** lib/press-gap: one press per tap. */
import { PRESS_GAP_MS, pressGoes } from '@/lib/press-gap';

test('the first press goes, a second within the gap does not, one after it does', () => {
  expect(pressGoes(0, 1000)).toBe(true);
  expect(pressGoes(1000, 1000 + 80)).toBe(false);
  expect(pressGoes(1000, 1000 + PRESS_GAP_MS - 1)).toBe(false);
  expect(pressGoes(1000, 1000 + PRESS_GAP_MS)).toBe(true);
});

test('a clock that went back never blocks', () => {
  expect(pressGoes(5000, 4000)).toBe(true);
});
