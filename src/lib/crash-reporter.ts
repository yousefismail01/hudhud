import type { ComponentType } from 'react';

import { CRASH_REPORTING, FILTERED_ROUTE_PARAMS, reportingOn, scrubRoute, type CrashReport } from '@/lib/crash-report';

/**
 * The native side of crash reporting: Expo's `expo-observe` (EAS Observe).
 * What a report carries is decided in `crash-report.ts`; this file only loads
 * the module, configures it and hands reports over.
 *
 * Nothing here may throw, and everything is a no-op where the native module is
 * missing (Expo Go), in development and in tests: the package is not even
 * loaded there, because loading it installs its own error handler.
 */

type Loaded = {
  Observe: { configure(config: Record<string, unknown>): void; markInteractive?(attributes?: Record<string, unknown>): void };
  AppMetrics: {
    reportError(error: Omit<CrashReport, 'context'>): void;
    logEvent(name: string, options?: { body?: string; attributes?: Record<string, string> }): void;
  };
  ObserveRoot: { wrap<P extends object>(component: ComponentType<P>): ComponentType<P> };
};

const isTest = typeof process !== 'undefined' && !!process.env?.JEST_WORKER_ID;
/** A release build (preview or production): the only place the package is loaded. */
const release = reportingOn({ dev: __DEV__, test: isTest, on: true });

let loaded: Loaded | null | undefined;

function load(): Loaded | null {
  if (loaded !== undefined) return loaded;
  loaded = null;
  if (!release) return null;
  try {
    // Lazily and guarded: `expo-observe` asks for its native module as it is imported, and throws without it.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const observe = require('expo-observe');
    if (observe?.Observe && observe?.AppMetrics && observe?.ObserveRoot) loaded = observe as Loaded;
  } catch {
    loaded = null;
  }
  return loaded;
}

let started = false;

/**
 * Called once, first thing in the root layout, at module scope (the navigation
 * integration must be on before any screen mounts). Sends errors and native
 * crashes, app start timings, and per-screen timings (how long each screen took
 * to draw, `cold_ttr` / `warm_ttr`) tagged with the route's pattern only: every
 * parameter the app reads is filtered out (`FILTERED_ROUTE_PARAMS`), which also
 * drops the resolved URL. The package's own error handler is off (the app's
 * handler in `error-log.ts` reports each error once, scrubbed); no network
 * traces or user attribute. With the switch off a release build is told to
 * dispatch nothing at all.
 */
export function startCrashReporting(): void {
  if (started) return;
  started = true;
  const observe = load();
  if (!observe) return;
  try {
    observe.Observe.configure({
      dispatchingEnabled: CRASH_REPORTING,
      dispatchInDebug: false,
      errorHandlingEnabled: false,
      networkTraces: false,
      environment: 'production',
      integrations: { 'expo-router': { filteredParams: [...FILTERED_ROUTE_PARAMS] } },
    });
  } catch {}
}

const sending = () => (CRASH_REPORTING ? load() : null);

let interactive = false;

/** The app is usable (the first real screen is up): the start's time to interactive. Once a launch. */
export function markInteractive(): void {
  if (interactive) return;
  interactive = true;
  const observe = sending();
  if (!observe?.Observe.markInteractive) return;
  try {
    observe.Observe.markInteractive();
  } catch {}
}

/** One caught JavaScript error. The caller (`recordError`) has already made sure it is sent once. */
export function sendReport(report: CrashReport): void {
  const observe = sending();
  if (!observe) return;
  try {
    const { context, ...error } = report;
    // Just before the error, so the service lists it under "Before the crash".
    observe.AppMetrics.logEvent('hudhud.error_context', { attributes: { route: context.route, caught: context.caught } });
    observe.AppMetrics.reportError(error);
  } catch {}
}

let lastRoute: string | null = null;

/**
 * The route trail: one event per change of screen, the route's pattern only
 * ("/juz/3", "/join/[code]"). It is what says where a native crash happened,
 * since nothing in JavaScript runs when one does.
 */
export function trailRoute(pathname: string | null | undefined): void {
  const route = scrubRoute(pathname);
  if (!route || route === lastRoute) return;
  lastRoute = route;
  const observe = sending();
  if (!observe) return;
  try {
    observe.AppMetrics.logEvent('hudhud.screen', { body: route, attributes: { route } });
  } catch {}
}

/** The root layout wrapped as the package asks (it marks the first render); the layout itself where the package is not loaded. */
export function withCrashReporting<P extends object>(component: ComponentType<P>): ComponentType<P> {
  const observe = load();
  if (!observe) return component;
  try {
    return observe.ObserveRoot.wrap(component);
  } catch {
    return component;
  }
}
