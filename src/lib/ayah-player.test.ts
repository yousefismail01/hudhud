/**
 * The player over fake audio players and made-up timings: what it loads, where it seeks, what it plays, and which
 * ayah it says is being recited, as the clock moves. The audio itself is never played.
 */
import { surahRange } from '@/data/quran';

type MockFake = {
  uri: string | null;
  isLoaded: boolean;
  playing: boolean;
  at: number;
  replaces: number;
  listener: ((s: { isLoaded: boolean; currentTime: number; didJustFinish: boolean }) => void) | null;
  replace: (s: { uri: string }) => void;
  seekTo: (sec: number) => Promise<void>;
  play: () => void;
  pause: () => void;
  setPlaybackRate: () => void;
  addListener: (event: string, fn: MockFake['listener']) => void;
};
const mockFakes: MockFake[] = [];

jest.mock('expo-audio', () => ({
  setAudioModeAsync: () => Promise.resolve(),
  createAudioPlayer: () => {
    const f: MockFake = {
      uri: null,
      isLoaded: false,
      playing: false,
      at: 0,
      replaces: 0,
      listener: null,
      replace(s) {
        this.uri = s.uri;
        this.isLoaded = false;
        this.replaces++;
      },
      seekTo(sec) {
        this.at = sec * 1000;
        return Promise.resolve();
      },
      play() {
        this.playing = true;
      },
      pause() {
        this.playing = false;
      },
      setPlaybackRate() {},
      addListener(_e, fn) {
        this.listener = fn;
      },
    };
    mockFakes.push(f);
    return f;
  },
}));

// Surah 1 (the basmala, ayah 1 at 1000-4000) and 112 (four ayahs) in two voices: 'afasy' starts each surah with its
// first ayah; 'ali-jaber' opens 112's file with the basmala (its first ayah begins at 3000).
const mockTimes: Record<string, Record<number, [number, number][]>> = {
  afasy: {
    1: [[1000, 4000], [4000, 8000], [8000, 12000], [12000, 16000], [16000, 20000], [20000, 24000], [24000, 30000]],
    112: [[0, 2500], [2700, 5000], [5200, 8000], [8200, 13000]],
  },
  'ali-jaber': {
    1: [[2000, 5000], [5000, 8000], [8000, 12000], [12000, 16000], [16000, 20000], [20000, 24000], [24000, 30000]],
    112: [[3000, 5500], [5700, 8000], [8200, 11000], [11200, 16000]],
  },
};
let mockReciter = 'afasy';
// 'husary-mujawwad' is ayah by ayah: a file per ayah.
jest.mock('./recitations', () => ({
  recitationOf: (r: string, surah: number) =>
    Promise.resolve(
      r === 'husary-mujawwad'
        ? { reciter: r, surah, url: '', durationMs: 0, ayahs: [0, 1, 2, 3, 4, 5, 6].slice(0, surah === 1 ? 7 : 4).map(() => [0, 1e15]), files: [0, 1, 2, 3, 4, 5, 6].slice(0, surah === 1 ? 7 : 4).map((i) => `${r}/${surah}/${i + 1}.mp3`) }
        : { reciter: r, surah, url: `${r}/${surah}.mp3`, durationMs: 30000, ayahs: mockTimes[r]?.[surah] ?? null, files: null },
    ),
}));
jest.mock('./mushaf-place', () => ({
  SPEEDS: [0.75, 1, 1.25, 1.5],
  readerPrefs: () => ({ reciter: mockReciter, rate: 1 }),
  keepPrefs: () => {},
}));
jest.mock('./surah-audio', () => ({ keptSurahUri: () => null, keptAyahUri: () => null }));

// eslint-disable-next-line import/first
import { next, play, previous, seekInAyah, stop, usePlayer, useProgress } from './ayah-player';

const S112 = surahRange(112).start;
const flush = () => new Promise<void>((r) => setImmediate(() => r()));
/** The fake now reciting: the one playing. */
const reciting = () => mockFakes.find((f) => f.playing);
/** Loads every fake that has a file, as the native player reports once ready. */
const loadAll = async () => {
  for (const f of mockFakes) {
    if (f.uri && !f.isLoaded) {
      f.isLoaded = true;
      f.listener?.({ isLoaded: true, currentTime: f.at / 1000, didJustFinish: false });
    }
  }
  await flush();
};
/** The reciting fake's clock moves to `ms`, reporting every 100 ms on the way as the native player does. */
const clock = async (ms: number, ended = false) => {
  const f = reciting()!;
  for (let t = Math.floor(f.at / 100) * 100 + 100; t < ms; t += 100) {
    if (reciting() !== f) return;
    f.at = t;
    f.listener?.({ isLoaded: true, currentTime: t / 1000, didJustFinish: false });
    await flush();
    if (f.at !== t) return; // it sought elsewhere
  }
  if (reciting() !== f) return;
  f.at = ms;
  f.listener?.({ isLoaded: true, currentTime: ms / 1000, didJustFinish: ended });
  await flush();
};
/** A report from the reciting fake at `ms` without moving its clock: one sent before a seek landed. */
const stale = async (ms: number) => {
  reciting()!.listener?.({ isLoaded: true, currentTime: ms / 1000, didJustFinish: false });
  await flush();
};

// usePlayer is a hook over the player's store; here React's store hook just reads it, outside any component.
let state: ReturnType<typeof usePlayer>;
jest.mock('react', () => ({ ...jest.requireActual('react'), useSyncExternalStore: (_s: unknown, get: () => unknown) => get() }));
const readPlayer = usePlayer;
const read = () => (state = readPlayer());

beforeEach(() => {
  stop();
  mockReciter = 'afasy';
  mockFakes.forEach((f) => {
    f.uri = null;
    f.isLoaded = false;
    f.playing = false;
    f.replaces = 0;
  });
});

describe('the gapless player', () => {
  it('at a surah’s first ayah, plays the basmala from Al-Fatihah 1:1, then the surah from its first ayah', async () => {
    play(S112, S112 + 3);
    await flush();
    await loadAll();
    read();
    expect(state.basmala).toBe(true);
    expect(reciting()!.uri).toBe('afasy/1.mp3');
    expect(reciting()!.at).toBe(1000);
    await clock(4000);
    await loadAll();
    read();
    expect(state.basmala).toBe(false);
    expect(reciting()!.uri).toBe('afasy/112.mp3');
    expect(reciting()!.at).toBe(0);
  });

  it('goes on to the next ayah by the file playing on: nothing loaded, nothing sought', async () => {
    play(S112 + 1, S112 + 3);
    await flush();
    await loadAll();
    const f = reciting()!;
    const replaces = f.replaces;
    await clock(4000);
    await clock(5300);
    read();
    expect(state.queue?.ayah).toBe(S112 + 2);
    expect(f.replaces).toBe(replaces);
    expect(f.at).toBe(5300);
  });

  it('repeats an ayah by seeking back to its start, and never says the basmala again on the repeat', async () => {
    play(S112, S112, 3);
    await flush();
    await loadAll();
    await clock(4000); // the basmala ends
    await loadAll();
    await clock(2700); // ayah 1 ends (the next ayah's start)
    read();
    expect(state.queue?.round).toBe(1);
    expect(state.basmala).toBe(false);
    expect(reciting()!.at).toBe(0);
    expect(reciting()!.uri).toBe('afasy/112.mp3');
  });

  it('plays the basmala from the surah’s own file when it opens with it', async () => {
    mockReciter = 'ali-jaber';
    play(S112, S112 + 3);
    await flush();
    await loadAll();
    read();
    expect(state.basmala).toBe(true);
    expect(reciting()!.uri).toBe('ali-jaber/112.mp3');
    expect(reciting()!.at).toBe(0);
    await clock(3100);
    read();
    expect(state.basmala).toBe(false);
    expect(state.queue?.ayah).toBe(S112);
  });

  it('skips the basmala to its ayah, and Back within a surah is a seek, not a load', async () => {
    mockReciter = 'ali-jaber';
    play(S112, S112 + 3);
    await flush();
    await loadAll();
    next();
    await flush();
    read();
    expect(state.basmala).toBe(false);
    expect(reciting()!.at).toBe(3000);
    await clock(5800); // into ayah 2
    read();
    expect(state.queue?.ayah).toBe(S112 + 1);
    const replaces = reciting()!.replaces;
    await clock(6100);
    previous(); // within its first seconds: the ayah before
    await flush();
    read();
    expect(state.queue?.ayah).toBe(S112);
    expect(reciting()!.at).toBe(3000);
    expect(reciting()!.replaces).toBe(replaces);
  });

  it('playing an earlier ayah while a later one plays: reports from the old place never step it on', async () => {
    play(S112 + 1, S112 + 3);
    await flush();
    await loadAll();
    await clock(9000); // into ayah 4
    read();
    expect(state.queue?.ayah).toBe(S112 + 3);
    play(S112 + 1, S112 + 3); // ayah 2 again, the same file: a seek back
    await flush();
    expect(reciting()!.at).toBe(2700);
    await stale(9100); // sent before the seek landed
    await stale(9200);
    read();
    expect(state.queue?.ayah).toBe(S112 + 1);
    await clock(3000);
    read();
    expect(state.queue?.ayah).toBe(S112 + 1);
  });

  it('catches up when reports come far apart (the screen locked)', async () => {
    play(S112, S112 + 3);
    await flush();
    await loadAll();
    await clock(4000);
    await loadAll();
    await clock(500);
    await stale(8500); // one report, two ayahs on
    read();
    expect(state.queue?.ayah).toBe(S112 + 3);
  });

  it('the bar dragged moves within the ayah', async () => {
    play(S112 + 1, S112 + 3);
    await flush();
    await loadAll();
    await clock(3000);
    seekInAyah(0.5); // ayah 2 is 2700 to 5000
    await flush();
    expect(reciting()!.at).toBe(3850);
    expect(useProgress().time).toBeCloseTo(1.15);
    read();
    expect(state.queue?.ayah).toBe(S112 + 1);
  });

  it('stops when the last ayah of the queue ends', async () => {
    play(S112 + 3, S112 + 3);
    await flush();
    await loadAll();
    await clock(13000, true);
    read();
    expect(state.queue).toBeNull();
  });

  it('ayah by ayah: the basmala is Al-Fatihah 1:1’s file, then each ayah’s own, the next loaded meanwhile', async () => {
    mockReciter = 'husary-mujawwad';
    play(S112, S112 + 1, 2);
    await flush();
    await loadAll();
    read();
    expect(state.basmala).toBe(true);
    expect(reciting()!.uri).toBe('husary-mujawwad/1/1.mp3');
    await clock(9000, true); // the basmala's file ends
    await loadAll();
    read();
    expect(state.basmala).toBe(false);
    expect(reciting()!.uri).toBe('husary-mujawwad/112/1.mp3');
    expect(mockFakes.some((f) => f.uri === 'husary-mujawwad/112/2.mp3')).toBe(true);
    await clock(7000, true); // ayah 1 ends: again (twice each), the same file from its start
    read();
    expect(state.queue?.round).toBe(1);
    expect(reciting()!.uri).toBe('husary-mujawwad/112/1.mp3');
    expect(reciting()!.at).toBe(0);
    await clock(7000, true); // ayah 1 ends again: on to ayah 2, from the player that had it loaded
    await loadAll();
    read();
    expect(state.queue?.ayah).toBe(S112 + 1);
    expect(reciting()!.uri).toBe('husary-mujawwad/112/2.mp3');
  });
});
