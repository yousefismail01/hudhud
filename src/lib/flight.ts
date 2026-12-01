/**
 * The flight recorder's record: what the app was doing in its last minutes,
 * kept on the phone so that when iOS ends it for memory (which leaves no crash
 * report and no "Last error"), the next launch can still say what grew. Never
 * sent anywhere: About shows it, and the reciter may copy it to us.
 *
 * Every `SAMPLE_MS` the recorder adds a sample: the screen, the JavaScript heap,
 * requests made and bytes sent so far, iOS memory warnings so far, and how late
 * the sample's own timer fired (a busy JavaScript thread fires it late), and the
 * mushaf's load: page fonts registered and whether a recitation plays (`gauges`,
 * set by the reader's modules, so a memory end in the mushaf says why). Only
 * the last `MAX_SAMPLES` are kept. Request paths are counted with anything that
 * looks like an id or code replaced, so no account or group is named.
 *
 * Pure: the recorder (lib/flight-recorder) supplies the clock and the storage.
 */

export const SAMPLE_MS = 10_000;
/** Fifteen minutes of samples. */
export const MAX_SAMPLES = 90;
/** Request paths counted by name; the rest are counted as "other". */
export const MAX_PATHS = 12;

export type Sample = {
  /** Seconds since the session began. */
  s: number;
  route: string | null;
  /** JavaScript heap, MB. */
  heap: number;
  /** Requests made since the session began. */
  req: number;
  /** KB sent in request bodies since the session began. */
  kb: number;
  /** iOS memory warnings since the session began. */
  warn: number;
  /** How late this sample's timer fired, ms. */
  lag: number;
  /** Mushaf page fonts registered, and 1 while a recitation plays (absent in older sessions). */
  fonts?: number;
  audio?: number;
};

export type Session = {
  /** When it began (ms). */
  at: number;
  version: string;
  samples: Sample[];
  /** Requests by path since the session began. */
  paths: Record<string, number>;
  /** True while the app is in the background: a session that ends so was closed by iOS there (or swiped away). */
  away: boolean;
  /** The heaviest moment seen: largest heap, and the slowest timer. */
  peakHeap: number;
  peakLag: number;
  peakLagRoute: string | null;
  /** Most page fonts registered at once. */
  peakFonts?: number;
};

export function newSession(at: number, version: string): Session {
  return { at, version, samples: [], paths: {}, away: false, peakHeap: 0, peakLag: 0, peakLagRoute: null };
}

/** A path with anything id-like replaced: `/rest/v1/rpc/group_view`, `/friend/:id`. */
export function cleanPath(path: string | null | undefined): string | null {
  if (typeof path !== 'string' || !path) return null;
  const bare = path.replace(/^[a-z]+:\/\/[^/]+/i, '').split(/[?#]/)[0];
  const parts = bare
    .split('/')
    .filter(Boolean)
    .slice(0, 6)
    .map((p) => (/^[a-z][a-z0-9_-]{0,39}$/i.test(p) && !/\d{4,}/.test(p) ? p : /^\d{1,3}$/.test(p) ? p : ':id'));
  return `/${parts.join('/')}`;
}

export function withRequest(session: Session, url: string): Session {
  const path = cleanPath(url) ?? 'other';
  const named = path in session.paths || Object.keys(session.paths).length < MAX_PATHS - 1;
  const key = named ? path : 'other';
  return { ...session, paths: { ...session.paths, [key]: (session.paths[key] ?? 0) + 1 } };
}

export function withSample(session: Session, sample: Sample): Session {
  const samples = [...session.samples, sample].slice(-MAX_SAMPLES);
  const slower = sample.lag > session.peakLag;
  return {
    ...session,
    samples,
    peakHeap: Math.max(session.peakHeap, sample.heap),
    peakLag: slower ? sample.lag : session.peakLag,
    peakLagRoute: slower ? sample.route : session.peakLagRoute,
    peakFonts: Math.max(session.peakFonts ?? 0, sample.fonts ?? 0),
  };
}

/** A saved session, read tolerantly: anything unreadable is none. */
export function readSession(text: string | null): Session | null {
  if (!text) return null;
  try {
    const v = JSON.parse(text) as Partial<Session>;
    if (!v || typeof v.at !== 'number' || !Array.isArray(v.samples)) return null;
    return {
      at: v.at,
      version: typeof v.version === 'string' ? v.version : '?',
      samples: v.samples.filter((x): x is Sample => !!x && typeof x.s === 'number' && typeof x.heap === 'number'),
      paths: v.paths && typeof v.paths === 'object' ? v.paths : {},
      away: v.away === true,
      peakHeap: typeof v.peakHeap === 'number' ? v.peakHeap : 0,
      peakLag: typeof v.peakLag === 'number' ? v.peakLag : 0,
      peakLagRoute: typeof v.peakLagRoute === 'string' ? v.peakLagRoute : null,
      peakFonts: typeof v.peakFonts === 'number' ? v.peakFonts : 0,
    };
  } catch {
    return null;
  }
}

function minutes(seconds: number): string {
  if (seconds < 60) return `${seconds} s`;
  const m = Math.floor(seconds / 60);
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`;
}

/**
 * The last session in a few lines, for About: how it ended, how long, where,
 * memory from first to last sample and at its peak, requests and data sent,
 * warnings, the slowest moment, the busiest request paths, then the samples of
 * its last minutes (every third: time, heap, requests).
 */
export function describeSession(session: Session): string {
  const first = session.samples[0];
  const last = session.samples[session.samples.length - 1];
  if (!first || !last) return `Last session (${session.version}): under ${SAMPLE_MS / 1000} s.`;
  const lines = [
    `Last session (${session.version}): ${session.away ? 'ended in the background' : 'ended while open'} after ${minutes(last.s)}, on ${last.route ?? '?'}.`,
    `Memory ${first.heap} → ${last.heap} MB (peak ${session.peakHeap}). Requests ${last.req}, ${last.kb} KB sent. Memory warnings ${last.warn}.`,
    `Slowest moment ${(session.peakLag / 1000).toFixed(1)} s late, on ${session.peakLagRoute ?? '?'}.`,
  ];
  if (session.peakFonts) lines.push(`Mushaf: up to ${session.peakFonts} page fonts at once${last.fonts !== undefined ? `, ${last.fonts} at the end` : ''}${last.audio ? ', reciting' : ''}.`);
  const top = Object.entries(session.paths)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([p, n]) => `${p} ×${n}`);
  if (top.length) lines.push(`Busiest: ${top.join(', ')}.`);
  const trail = session.samples.filter((_, i, all) => (all.length - 1 - i) % 3 === 0).map((x) => `${x.s}s ${x.heap}MB ${x.req}r${x.warn ? ` ${x.warn}w` : ''}${x.lag > 1000 ? ` ${Math.round(x.lag / 100) / 10}s-late` : ''}${x.fonts ? ` ${x.fonts}f` : ''}${x.audio ? ' ♪' : ''} ${x.route ?? ''}`);
  lines.push(trail.join(' · '));
  return lines.join('\n');
}
