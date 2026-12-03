/**
 * The mushaf's page fonts (lib/qcf.ts, QPC V4, woff2: plain ~25 KB a page, tajweed ~100 KB; per style): each downloaded once
 * from the Quran.com CDN into the documents directory (kept, so the whole mushaf works offline once it is
 * there) and registered with expo-font under `qcfFamily(page)`. `downloadMushaf` fetches every page in the
 * background (the reader starts it); a page still missing is drawn from the bundled text meanwhile
 * (ui/mushaf-page.tsx). The requests carry nothing about the reciter: plain GETs of public files.
 */
import { Platform } from 'react-native';
import { Directory, File, Paths } from 'expo-file-system';
import * as Font from 'expo-font';
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';

import { BISMILLAH_PAGE, QCF_PAGES, qcfFamily, qcfFontUrl, type QcfStyle } from './qcf';
import { bytesIn } from './files';
import { setFlightGauge } from './flight-recorder';

const loading = new Map<string, Promise<void>>();
/** How long after it is asked the whole-mushaf download begins. */
const DOWNLOAD_AFTER_MS = 800;
const fetching = new Map<string, Promise<File>>();

function folder(style: QcfStyle): Directory {
  const dir = new Directory(Paths.document, `mushaf-qpc-v4-${style}`);
  if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
  return dir;
}

const fileOf = (page: number, style: QcfStyle) => new File(folder(style), `p${page}.woff2`);
const onPhone = (page: number, style: QcfStyle) => {
  const file = fileOf(page, style);
  return file.exists && !!file.size;
};

/** The page's font file in a style, downloaded if it is not on the phone yet. */
function fetchFont(page: number, style: QcfStyle): Promise<File> {
  const file = fileOf(page, style);
  if (file.exists && file.size) return Promise.resolve(file);
  const key = `${style}${page}`;
  const known = fetching.get(key);
  if (known) return known;
  const job = (async () => {
    // Downloaded beside, then moved: a download cut short never leaves a broken font in place.
    const part = new File(folder(style), `p${page}.woff2.part`);
    if (part.exists) part.delete();
    await File.downloadFileAsync(qcfFontUrl(page, style), part);
    part.move(file);
    return file;
  })();
  fetching.set(key, job);
  job.catch(() => undefined).finally(() => fetching.delete(key));
  return job;
}

/**
 * Registered fonts are kept to `KEEP_FONTS` on Android (owner: never let the mushaf build up memory; iOS cannot release one, see `trim`). Each registered page font
 * stays in memory until released, and reading through the book would otherwise register every page's (up to 604,
 * ~100 KB each in tajweed). A font is released least recently used first, never one a drawn page holds
 * (`useQcfFont`, `held`) nor the opening bismillah's; a released page's font comes back from the phone in a moment.
 */
const KEEP_FONTS = 40;
/** Registered families, least recently used first (a Map keeps insertion order). */
const recent = new Map<string, true>();
/** How many drawn pages hold each family. */
const held = new Map<string, number>();
/** The opening bismillah's font in each style: every surah's first page draws it, so it is never released. */
const OPENING = new Set((['plain', 'tajweed-light', 'tajweed-dark'] as const).map((style) => qcfFamily(BISMILLAH_PAGE, style)));

function used(family: string) {
  recent.delete(family);
  recent.set(family, true);
}

function trim() {
  // iOS: expo-font cannot unregister a font there (`unloadAsync` is unavailable and throws, Q-072). A font registered
  // by URL is mapped from its file, not copied into memory, so keeping it costs little; trying to release it only
  // dropped expo-font's record, so the next visit unregistered and registered the same file again. So no cap on iOS.
  if (Platform.OS === 'ios') return;
  if (recent.size <= KEEP_FONTS) return;
  for (const family of recent.keys()) {
    if (recent.size <= KEEP_FONTS) break;
    if ((held.get(family) ?? 0) > 0 || OPENING.has(family)) continue;
    recent.delete(family);
    Font.unloadAsync(family).catch(() => undefined);
  }
}

function hold(family: string) {
  held.set(family, (held.get(family) ?? 0) + 1);
  used(family);
}

function release(family: string) {
  const n = (held.get(family) ?? 1) - 1;
  if (n > 0) held.set(family, n);
  else held.delete(family);
}

/**
 * A page's two tajweed fonts (light and dark) carry one PostScript name (`QCF4001_COLOR` for both). iOS keeps the first
 * font registered under a name for the life of the process: registering the other is refused (expo-font's
 * `duplicatedName`), its family then draws the first one's glyphs (Q-068: after a switch to dark, black text on the
 * dark page), and expo-font cannot unregister a font on iOS (`unloadAsync` is unavailable there). So the first tajweed
 * style registered for a page (`colour`) is the only one it can have until the app is launched again; asked for the
 * other, the page is drawn in the plain font (`qcfStyleFor`), whose name is its own and whose ink is the theme's text.
 */
const colour = new Map<number, QcfStyle>();

/** The style a page can be drawn in now: `style`, or plain when the page's other tajweed font holds the shared name. */
export function qcfStyleFor(page: number, style: QcfStyle): QcfStyle {
  const held = colour.get(page);
  return style !== 'plain' && held !== undefined && held !== style ? 'plain' : style;
}

export function qcfFontReady(page: number, style: QcfStyle = 'plain'): boolean {
  return Font.isLoaded(qcfFamily(page, style));
}

/** `download` false: only a font already on the phone (dev previews never touch the network). */
export function loadQcfFont(page: number, download = true, style: QcfStyle = 'plain'): Promise<void> {
  if (qcfFontReady(page, style)) return Promise.resolve();
  const key = `${style}${page}`;
  const known = loading.get(key);
  if (known) return known;
  if (!download && !onPhone(page, style)) return Promise.reject(new Error('not on the phone'));
  const family = qcfFamily(page, style);
  const job = fetchFont(page, style)
    .then(async (file) => {
      await Font.loadAsync({ [family]: file.uri });
      if (style !== 'plain' && !colour.has(page)) colour.set(page, style);
    })
    .then(() => {
      used(family);
      trim();
    });
  loading.set(key, job);
  job.catch(() => undefined).finally(() => loading.delete(key));
  return job;
}

/** How far the whole mushaf's download has come. */
export type MushafDownload = { style: QcfStyle; have: number; total: number; running: boolean; failed: boolean };

let progress: MushafDownload = { style: 'plain', have: -1, total: QCF_PAGES, running: false, failed: false };
const listeners = new Set<() => void>();
const publish = (next: MushafDownload) => {
  progress = next;
  listeners.forEach((l) => l());
};

/** Pages on the phone, per style, once counted (604 file checks: never on a tap). */
const tallies = new Map<QcfStyle, number>();
const counting = new Set<QcfStyle>();
const pending = new Map<QcfStyle, MushafDownload>();

function counted(style: QcfStyle = progress.style): MushafDownload {
  if (progress.have >= 0 && progress.style === style) return progress;
  if (progress.running) return progress;
  const known = tallies.get(style);
  if (known !== undefined) {
    progress = { ...progress, style, have: known, failed: false };
    return progress;
  }
  // Counted a moment later, off the tap that asked (switching the script felt slow): unknown meanwhile.
  if (!counting.has(style)) {
    counting.add(style);
    setTimeout(() => {
      let have = 0;
      for (let p = 1; p <= QCF_PAGES; p++) if (onPhone(p, style)) have++;
      tallies.set(style, have);
      counting.delete(style);
      if (!progress.running) publish({ ...progress, style, have, failed: false });
    }, 0);
  }
  if (progress.style === style) return progress;
  // One object per style while it is counted: a store's reading must not change between asks.
  let waiting = pending.get(style);
  if (!waiting) pending.set(style, (waiting = { style, have: -1, total: QCF_PAGES, running: false, failed: false }));
  return waiting;
}

/** Fetches every page not yet on the phone, four at a time. Safe to call again: one run at a time. */
/** The V2 page fonts of earlier builds (up to ~94 MB), no longer read: removed once. */
function removeV2(): void {
  try {
    const old = new Directory(Paths.document, 'mushaf-qcf-v2');
    if (old.exists) old.delete();
  } catch {
    // Only space: tried again next time.
  }
}

/** The mushaf's page fonts on the phone, every style, in bytes. */
export function mushafBytes(): number {
  return (['plain', 'tajweed-light', 'tajweed-dark'] as const).reduce((n, style) => n + bytesIn(new Directory(Paths.document, `mushaf-qpc-v4-${style}`)), 0);
}

// The flight recorder's gauge (lib/flight): page fonts registered now (KEEP_FONTS at most, beside those drawn pages hold).
setFlightGauge('fonts', () => recent.size);

export async function downloadMushaf(style: QcfStyle): Promise<void> {
  // A moment after the reader opens or the script changes: its 604 file checks never hold up that tap.
  await new Promise((resolve) => setTimeout(resolve, DOWNLOAD_AFTER_MS));
  removeV2();
  const now = counted(style);
  if (now.style !== style) return;
  if (now.running || now.have >= QCF_PAGES) return;
  publish({ ...now, running: true, failed: false });
  const missing = Array.from({ length: QCF_PAGES }, (_, i) => i + 1).filter((p) => !onPhone(p, style));
  let failures = 0;
  let next = 0;
  await Promise.all(
    Array.from({ length: 4 }, async () => {
      while (next < missing.length && failures < 8) {
        const page = missing[next++];
        try {
          await fetchFont(page, style);
          publish({ ...progress, have: progress.have + 1 });
          tallies.set(style, progress.have);
        } catch {
          failures++;
        }
      }
    }),
  );
  publish({ ...progress, running: false, failed: progress.have < QCF_PAGES });
}

/** The whole mushaf's download, for a screen. */
export function useMushafDownload(style: QcfStyle): MushafDownload {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => counted(style),
  );
}

export type FontState = 'ready' | 'loading' | 'failed';

/** Pages either side of the one in view whose fonts are registered ahead, so a swipe never lands on one still loading. */
export const PREFETCH_PAGES = 5;

/**
 * Registers the fonts of the pages around `page` (and the opening bismillah's) that are already on the
 * phone, nearest first. Registering a downloaded font takes a moment; done ahead, a page is drawn in its
 * own font the first time it is seen. Pages not yet downloaded are left to the background download.
 */
export function prefetchQcfFonts(page: number, style: QcfStyle): void {
  const pages = [page, BISMILLAH_PAGE];
  for (let d = 1; d <= PREFETCH_PAGES; d++) pages.push(page + d, page - d);
  for (const p of pages) {
    const drawn = qcfStyleFor(p, style);
    if (p < 1 || p > QCF_PAGES || qcfFontReady(p, drawn) || !onPhone(p, drawn)) continue;
    loadQcfFont(p, false, drawn).catch(() => undefined);
  }
}

/**
 * A page's font for a screen: loads it while `wanted`; `retry` tries a failed page again. `offline`: never downloads.
 * `local`: the font file is on the phone, so 'loading' is a moment's registering, not a download (the page
 * waits for it rather than drawing the bundled text in another font first).
 */
export function useQcfFont(page: number, wanted: boolean, offline = false, style: QcfStyle = 'plain'): { state: FontState; local: boolean; retry: () => void } {
  const [attempt, setAttempt] = useState(0);
  // What the last load for this page and attempt came to; while none has, the page is loading.
  const [outcome, setOutcome] = useState<{ page: number; attempt: number; failed: boolean } | null>(null);
  // Held while drawn: never released from under a page on screen.
  useEffect(() => {
    if (!wanted) return;
    const family = qcfFamily(page, style);
    hold(family);
    return () => release(family);
  }, [page, wanted, style]);
  useEffect(() => {
    if (!wanted || qcfFontReady(page, style)) return;
    let live = true;
    loadQcfFont(page, !offline, style).then(
      () => live && setOutcome({ page, attempt, failed: false }),
      () => live && setOutcome({ page, attempt, failed: true }),
    );
    return () => {
      live = false;
    };
  }, [page, wanted, attempt, offline, style]);
  const state: FontState = qcfFontReady(page, style) ? 'ready' : outcome && outcome.page === page && outcome.attempt === attempt && outcome.failed ? 'failed' : 'loading';
  // Asked of the file system only while the font is not ready, once per page and style.
  const ready = state === 'ready';
  const local = useMemo(() => !ready && onPhone(page, style), [ready, page, style]);
  return { state, local, retry: () => setAttempt((n) => n + 1) };
}
