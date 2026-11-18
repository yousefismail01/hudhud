/**
 * The app's router: Expo Router's own, with `push`, `navigate` and `replace` guarded against a
 * double tap (lib/nav-guard: the same navigation within a moment is dropped). Import `router` from
 * here, never from 'expo-router' (ESLint enforces it). `back` with nothing to go back to (a screen
 * opened cold by a link) goes to the tabs instead of failing with an unhandled GO_BACK. Everything
 * else is passed through unchanged.
 *
 * Every method is looked up on Expo Router's object when it is called, never copied: that object is
 * filled in after the first render (before it, its methods throw), so a copy taken as this module
 * loads would keep the placeholders.
 */
import { router as expoRouter } from 'expo-router';

import { type Last, navKey, shouldNavigate } from '@/lib/nav-guard';

type Router = typeof expoRouter;
const GUARDED = new Set<PropertyKey>(['push', 'navigate', 'replace']);

let last: Last = null;

export const router: Router = new Proxy(expoRouter, {
  get(target, prop, receiver) {
    if (prop === 'back') {
      return () => {
        if (target.canGoBack()) target.back();
        else target.replace('/');
      };
    }
    if (!GUARDED.has(prop)) return Reflect.get(target, prop, receiver);
    return (...args: unknown[]) => {
      const decision = shouldNavigate(last, navKey(String(prop), args[0]), Date.now());
      last = decision.last;
      if (!decision.go) return undefined;
      const live = Reflect.get(target, prop, receiver) as (...a: unknown[]) => unknown;
      return live(...args);
    };
  },
});
