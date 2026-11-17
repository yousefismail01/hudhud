/** The double-tap guard (lib/nav-guard): a repeat of the same navigation within a moment is dropped. */
import { navKey, REPEAT_MS, shouldNavigate } from '@/lib/nav-guard';

describe('the same navigation twice in a moment goes once', () => {
  test('a double tap on Settings pushes it once; a tap after the moment pushes it again', () => {
    const key = navKey('push', '/settings');
    const first = shouldNavigate(null, key, 1000);
    expect(first.go).toBe(true);
    expect(shouldNavigate(first.last, key, 1000 + 120).go).toBe(false);
    expect(shouldNavigate(first.last, key, 1000 + REPEAT_MS - 1).go).toBe(false);
    expect(shouldNavigate(first.last, key, 1000 + REPEAT_MS).go).toBe(true);
  });

  test('a different screen, a different method or different params always goes', () => {
    const first = shouldNavigate(null, navKey('push', '/settings'), 1000).last;
    expect(shouldNavigate(first, navKey('push', '/streak'), 1010).go).toBe(true);
    expect(shouldNavigate(first, navKey('replace', '/settings'), 1010).go).toBe(true);
    const friendA = shouldNavigate(null, navKey('push', { pathname: '/friend', params: { id: 'a' } }), 1000).last;
    expect(shouldNavigate(friendA, navKey('push', { pathname: '/friend', params: { id: 'b' } }), 1010).go).toBe(true);
  });

  test('an href object is one key whatever the order of its fields, and undefined params do not count', () => {
    expect(navKey('push', { pathname: '/recite', params: { task: 'old' } })).toBe(navKey('push', { params: { task: 'old' }, pathname: '/recite' }));
    expect(navKey('push', { pathname: '/recite', params: { task: 'old', x: undefined } })).toBe(navKey('push', { pathname: '/recite', params: { task: 'old' } }));
  });

  test('a clock that went backwards never blocks', () => {
    const first = shouldNavigate(null, navKey('push', '/settings'), 5000).last;
    expect(shouldNavigate(first, navKey('push', '/settings'), 4000).go).toBe(true);
  });
});
