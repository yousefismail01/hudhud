/**
 * The mushaf's recitation player: one for the app, reciting a queue of ayahs, each `times` times, and saying which
 * ayah is being recited so the page can mark it and turn.
 *
 * Gapless (owner's decision, 2026-12-01): every recitation is a surah-by-surah file from QUL with each ayah's place
 * in it (lib/recitations). The player plays the surah's file and follows the ayahs by the clock: going on to the next
 * ayah is the file playing on, with nothing loaded between ayahs; a repeat, Back and a jump are seeks in the same file.
 * Two players take turns so the next surah's file (or, after the basmala, the surah's) is already loaded. A reciter
 * QUL has only ayah by ayah (`files`) plays a file per ayah, the next ayah's loading in the other player meanwhile.
 *
 * The reciter is always the reader's last choice (lib/mushaf-place `reciter`; owner, 2026-12-01): every recitation
 * reads it, and choosing a reciter (`setReciter`) keeps it. Every reciter offered has every surah timed.
 *
 * The basmala (lib/audio-reciters `opensWithBasmala`, `basmalaIn`): recited once as the recitation arrives at a
 * surah's first ayah, from the surah's own file when it opens with it, else from the same voice's Al-Fatihah 1:1.
 * Never again while it stays on that ayah (its repeats, Back to its start, another reciter); again once it has moved
 * to another ayah and comes back, at a new surah, or after Stop.
 *
 * While it plays, the audio session is the recitation's (heard with the ringer off, other audio paused, and on
 * in the background); when it stops, the interface sounds' own session (ui/sound.ts: silent with the ringer off,
 * mixing) is put back. The request for each file carries nothing about the reciter: a plain GET of a public file.
 */
import { type AudioPlayer, createAudioPlayer, setAudioModeAsync } from 'expo-audio';
import { useSyncExternalStore } from 'react';

import { ayahRef, surahRange } from '@/data/quran';

import { ayahIndexAt, basmalaIn, opensWithBasmala, type Queue, reciterOf, stepQueue } from './audio-reciters';
import { setFlightGauge } from './flight-recorder';
import { keepPrefs, readerPrefs, SPEEDS } from './mushaf-place';
import { recitationOf, type SurahRecitation } from './recitations';
import { keptAyahUri, keptSurahUri } from './surah-audio';

/** `reciter`: the reader's choice. `basmala`: the basmala before `queue.ayah` (a surah's first) is being recited. */
export type PlayerState = { queue: Queue | null; basmala: boolean; reciter: string; paused: boolean; failed: boolean; rate: number };

let state: PlayerState = { queue: null, basmala: false, reciter: '', paused: false, failed: false, rate: 1 };
const listeners = new Set<() => void>();
const publish = (next: PlayerState) => {
  state = next;
  listeners.forEach((l) => l());
};

/** Where the ayah being recited is, in seconds: its own store, so only the player card redraws while it plays. */
export type Progress = { time: number; duration: number };
let progress: Progress = { time: 0, duration: 0 };
const progressListeners = new Set<() => void>();
const publishProgress = (next: Progress) => {
  if (next.time === progress.time && next.duration === progress.duration) return;
  progress = next;
  progressListeners.forEach((l) => l());
};

// The flight recorder's gauge (lib/flight): 1 while a recitation plays.
setFlightGauge('audio', () => (state.queue && !state.paused ? 1 : 0));

/** The two players: `current` recites; the other may hold the next file, loaded. */
let players: AudioPlayer[] = [];
let current = 0;
/** What each player has loaded (a voice's surah file), so a seek in it needs no load. */
const loaded: (string | null)[] = [null, null];
/** A seek waiting for a player's file to load, and whether to play once there. */
const waiting: ({ ms: number; play: boolean } | null)[] = [null, null];
/**
 * A seek in each player, until the player's clock is there: reports made before it landed (the old place) are not
 * the recitation's, and would step the ayah on from where it was (a tap back to an earlier ayah, highlighted ahead).
 * `ms` is where it goes; `by` is when to stop waiting for a report there (a report may never land on it exactly).
 */
const sought: ({ ms: number; by: number } | null)[] = [null, null];
const SEEK_WAIT_MS = 1500;
/** Whether a report at `ms` from player `i` is the recitation's: no seek is on its way, or it has landed. */
function settled(i: number, ms: number): boolean {
  const s = sought[i];
  if (!s) return true;
  if ((ms >= s.ms - 300 && ms <= s.ms + 1000) || Date.now() > s.by) {
    sought[i] = null;
    return true;
  }
  return false;
}
function seek(i: number, ms: number): Promise<void> {
  sought[i] = { ms, by: Date.now() + SEEK_WAIT_MS };
  return players[i].seekTo(ms / 1000, 0, 0);
}

/** The surah being recited in the current player, or null while the basmala from Al-Fatihah plays. */
let rec: SurahRecitation | null = null;
/** The basmala from Al-Fatihah: it ends at `end` ms, then `then` (the surah, loaded in the other player) plays from `at`, ayah `index`. */
let clip: { end: number; then: SurahRecitation; at: number; index: number } | null = null;
/** Bumped by every new start: an answer from an older one (a file read) is dropped. */
let epoch = 0;
/** The surah's first ayah whose basmala has been recited while the recitation stays on it; null once it moves on. */
let basmalaFor: number | null = null;

/** The file for ayah `index` (0-based in its surah): the surah's whole file (gapless), or the ayah's own. */
const keyOf = (r: SurahRecitation, index: number) => (r.files ? `${r.reciter}/${r.surah}/${index}` : `${r.reciter}/${r.surah}`);
/** A kept file (lib/surah-audio) plays from the phone; otherwise it streams. */
const uriOf = (r: SurahRecitation, index: number) =>
  r.files ? (keptAyahUri(r.reciter, r.surah, index + 1) ?? r.files[index]) : (keptSurahUri(r.reciter, r.surah) ?? r.url);
/** Where ayah `index` begins in its file. */
const atOf = (r: SurahRecitation, index: number) => (r.files ? 0 : (r.ayahs[index]?.[0] ?? 0));
const indexOf = (r: SurahRecitation, ayah: number) => ayah - surahRange(r.surah).start;

function makePlayer(i: number): AudioPlayer {
  const p = createAudioPlayer(null, { updateInterval: 100 });
  p.addListener('playbackStatusUpdate', (status) => {
    const pending = waiting[i];
    if (pending && status.isLoaded) {
      waiting[i] = null;
      void seek(i, pending.ms).then(() => {
        if (pending.play && i === current && !state.paused) p.play();
      });
      return;
    }
    if (i !== current || !state.queue || waiting[i]) return;
    if (!settled(i, (status.currentTime ?? 0) * 1000) && !status.didJustFinish) return;
    tick((status.currentTime ?? 0) * 1000, !!status.didJustFinish, (status.duration ?? 0) * 1000);
  });
  return p;
}

function ensurePlayers() {
  if (!players.length) players = [makePlayer(0), makePlayer(1)];
}

/** Loads ayah `index`'s file into player `i` (unless it has it) and puts it at `ms`, playing once there if `play`. */
function cue(i: number, r: SurahRecitation, ms: number, play: boolean, index: number) {
  const p = players[i];
  const key = keyOf(r, index);
  p.setPlaybackRate(state.rate);
  if (loaded[i] === key && p.isLoaded) {
    waiting[i] = null;
    void seek(i, ms).then(() => {
      if (play && i === current && !state.paused) p.play();
    });
    return;
  }
  p.pause();
  loaded[i] = key;
  sought[i] = null;
  waiting[i] = { ms, play };
  p.replace({ uri: uriOf(r, index) });
}

/** Ayah by ayah: ayah `index`'s file in the other player, loaded while this one plays. */
function preloadAyah(r: SurahRecitation, index: number) {
  if (!r.files || index >= r.files.length) return;
  const other = 1 - current;
  const key = keyOf(r, index);
  if (loaded[other] === key) return;
  players[other].pause();
  loaded[other] = key;
  waiting[other] = null;
  players[other].replace({ uri: uriOf(r, index) });
}

/** Ayah by ayah: plays ayah `index`'s file, from the other player when it has it loaded, and readies the one after. */
function playAyahFile(r: SurahRecitation, index: number) {
  const other = 1 - current;
  if (loaded[other] === keyOf(r, index) && players[other].isLoaded) {
    players[current].pause();
    current = other;
  }
  cue(current, r, 0, !state.paused, index);
  preloadAyah(r, index + 1);
}

/** The clock moved in the reciting player: the basmala ends, an ayah ends (on, again, or done), or the file ends. */
function tick(ms: number, ended: boolean, fileMs: number) {
  const queue = state.queue;
  if (!queue) return;
  if (clip) {
    publishProgress({ time: Math.max(0, ms / 1000), duration: clip.end / 1000 });
    if (ms >= clip.end || ended) {
      const { then, at, index } = clip;
      clip = null;
      players[current].pause();
      current = 1 - current;
      rec = then;
      publish({ ...state, basmala: false });
      cue(current, then, at, true, index);
      preloadAyah(then, index + 1);
    }
    return;
  }
  if (!rec) return;
  const index = indexOf(rec, queue.ayah);
  if (rec.files) {
    // Ayah by ayah: the file is the ayah; when it ends, the queue steps.
    publishProgress({ time: ms / 1000, duration: fileMs / 1000 });
    if (!ended) return;
    const after = stepQueue(queue);
    if (!after) {
      stop();
      return;
    }
    if (after.ayah === queue.ayah) {
      publish({ ...state, queue: after });
      cue(current, rec, 0, true, index);
      return;
    }
    if (after.ayah === queue.ayah + 1 && index + 1 < rec.files.length) {
      publish({ ...state, queue: after });
      playAyahFile(rec, index + 1);
      return;
    }
    void start(after);
    return;
  }
  const [from, to] = rec.ayahs[index] ?? [0, 0];
  if (state.basmala) {
    publishProgress({ time: ms / 1000, duration: from / 1000 });
    if (ms >= from) publish({ ...state, basmala: false });
    return;
  }
  // The clock past the next ayah too (reports come further apart with the screen locked): the queue catches up.
  const there = ayahIndexAt(rec.ayahs, ms);
  if (queue.times === 1 && there > index + 1 && queue.ayah + (there - index) <= queue.end && ms < rec.ayahs[there][1]) {
    publish({ ...state, queue: { ...queue, ayah: queue.ayah + (there - index), round: 0 } });
    if (there + 1 === rec.ayahs.length) readyNextSurah(state.queue!);
    return;
  }
  publishProgress({ time: Math.max(0, (ms - from) / 1000), duration: (to - from) / 1000 });
  // A gap after an ayah belongs to it; the next ayah begins at its own start.
  const next = rec.ayahs[index + 1];
  const done = ended || ms >= (next ? next[0] : to);
  if (!done && ms < to) return;
  if (!done && !(queue.round + 1 < queue.times) && queue.ayah < queue.end && next) return; // playing on: wait for the next ayah's start
  const after = stepQueue(queue);
  if (!after) {
    stop();
    return;
  }
  if (after.ayah === queue.ayah) {
    // Again: back to its start, no basmala.
    publish({ ...state, queue: after });
    cue(current, rec, from, true, index);
    return;
  }
  if (after.ayah === queue.ayah + 1 && next) {
    // On: the file plays on; the next file is readied near the surah's end.
    publish({ ...state, queue: after });
    if (index + 2 === rec.ayahs.length) readyNextSurah(after);
    return;
  }
  void start(after);
}

/** In a surah's last ayah, with the queue going on past it: the next surah's file loads in the other player. */
function readyNextSurah(queue: Queue) {
  if (queue.ayah >= queue.end) return;
  const mine = epoch;
  void recitationOf(state.reciter, ayahRef(queue.ayah + 1).surah.n).then((r) => {
    if (!r || mine !== epoch || clip) return;
    const other = 1 - current;
    if (loaded[other] === keyOf(r, 0)) return;
    players[other].pause();
    loaded[other] = keyOf(r, 0);
    waiting[other] = null;
    players[other].replace({ uri: uriOf(r, 0) });
  });
}

/** Recites from `queue`: the surah's file at the ayah, with the basmala first when it arrives at a surah's first ayah. */
async function start(queue: Queue) {
  ensurePlayers();
  const mine = ++epoch;
  const reciter = reciterOf(readerPrefs().reciter).id;
  clip = null;
  if (basmalaFor !== null && basmalaFor !== queue.ayah) basmalaFor = null;
  const wanted = queue.round === 0 && opensWithBasmala(queue.ayah) && basmalaFor !== queue.ayah;
  publish({ ...state, queue, reciter, basmala: wanted, paused: false, failed: false });
  publishProgress({ time: 0, duration: 0 });
  const surah = ayahRef(queue.ayah).surah.n;
  const r = await recitationOf(reciter, surah).catch(() => null);
  if (mine !== epoch) return;
  if (!r) {
    publish({ ...state, failed: true, paused: true });
    return;
  }
  const index = indexOf(r, queue.ayah);
  const at = atOf(r, index);
  // The file in the other player already (the next surah, readied): it takes over.
  if (loaded[current] !== keyOf(r, index) && loaded[1 - current] === keyOf(r, index)) {
    players[current].pause();
    current = 1 - current;
  }
  if (!wanted) {
    rec = r;
    cue(current, r, at, true, index);
    preloadAyah(r, index + 1);
    return;
  }
  basmalaFor = queue.ayah;
  if (!r.files && basmalaIn(r.ayahs) === 'file') {
    rec = r;
    cue(current, r, 0, true, index);
    return;
  }
  // The basmala from the same voice's Al-Fatihah, the surah loading meanwhile in the other player.
  const fatihah = await recitationOf(r.reciter, 1).catch(() => null);
  if (mine !== epoch) return;
  if (!fatihah) {
    rec = r;
    publish({ ...state, basmala: false });
    cue(current, r, at, true, index);
    preloadAyah(r, index + 1);
    return;
  }
  const [bFrom, bTo] = fatihah.ayahs[0];
  rec = null;
  clip = { end: bTo, then: r, at, index };
  cue(current, fatihah, bFrom, true, 0);
  cue(1 - current, r, at, false, index);
}

/** The saved speed (Mushaf settings) is read once, at the first recitation. */
let rateRead = false;

/** Recites from `from` through `to`, each ayah `times` times, in the reader's chosen reciter. */
export function play(from: number, to: number, times = 1): void {
  if (!rateRead) {
    rateRead = true;
    publish({ ...state, rate: readerPrefs().rate });
  }
  // Recitation keeps going with the screen locked or another app in front (UIBackgroundModes audio, app.json).
  void setAudioModeAsync({ playsInSilentMode: true, interruptionMode: 'doNotMix', shouldPlayInBackground: true, allowsRecording: false }).catch(() => {});
  void start({ ayah: from, end: Math.max(from, to), times: Math.max(1, times), round: 0 });
}

/** Moves within the ayah being recited to `share` (0 to 1) of it: the player card's bar, dragged. */
export function seekInAyah(share: number): void {
  const queue = state.queue;
  if (!queue || !rec || clip || state.basmala) return;
  const index = indexOf(rec, queue.ayah);
  const at = Math.max(0, Math.min(0.98, share));
  const durationMs = rec.files ? progress.duration * 1000 : (rec.ayahs[index]?.[1] ?? 0) - (rec.ayahs[index]?.[0] ?? 0);
  if (durationMs <= 0) return;
  cue(current, rec, atOf(rec, index) + at * durationMs, !state.paused, index);
  publishProgress({ time: (at * durationMs) / 1000, duration: durationMs / 1000 });
}

export function pause(): void {
  players[current]?.pause();
  publish({ ...state, paused: true });
}

export function resume(): void {
  if (!state.queue) return;
  publish({ ...state, paused: false });
  if (!waiting[current]) players[current]?.play();
}

export function stop(): void {
  epoch++;
  players.forEach((p) => p.pause());
  clip = null;
  basmalaFor = null;
  waiting[0] = waiting[1] = null;
  sought[0] = sought[1] = null;
  publish({ ...state, queue: null, basmala: false, paused: false });
  void setAudioModeAsync({ playsInSilentMode: false, interruptionMode: 'mixWithOthers', shouldPlayInBackground: false, allowsRecording: false }).catch(() => {});
}

/** Ayah `index` of the surah in hand: a seek in its file, or (ayah by ayah) its own file. */
function goTo(r: SurahRecitation, index: number) {
  if (r.files) playAyahFile(r, index);
  else cue(current, r, atOf(r, index), !state.paused, index);
}

/** Skips to the next ayah (or ends); from the basmala, to the ayah it opens. */
export function next(): void {
  const queue = state.queue;
  if (!queue) return;
  if (state.basmala) {
    if (clip) {
      tick(clip.end, true, 0);
    } else if (rec) {
      const index = indexOf(rec, queue.ayah);
      publish({ ...state, basmala: false });
      cue(current, rec, atOf(rec, index), true, index);
    }
    return;
  }
  const after = stepQueue({ ...queue, round: queue.times - 1 });
  if (!after) {
    stop();
    return;
  }
  if (rec && ayahRef(after.ayah).surah.n === rec.surah) {
    publish({ ...state, queue: after });
    goTo(rec, indexOf(rec, after.ayah));
    return;
  }
  void start(after);
}

/** Back to the start of this ayah (past its first seconds, or at the queue's first), else to the ayah before. */
export function previous(): void {
  const queue = state.queue;
  if (!queue || !rec || clip) return;
  const index = indexOf(rec, queue.ayah);
  if (progress.time > 2 || queue.ayah <= 1 || state.basmala) {
    cue(current, rec, state.basmala ? 0 : atOf(rec, index), !state.paused, index);
    return;
  }
  const back = { ...queue, ayah: queue.ayah - 1, round: 0 };
  if (index > 0) {
    basmalaFor = null;
    publish({ ...state, queue: back });
    goTo(rec, index - 1);
    return;
  }
  void start(back);
}

/** The reader's reciter: kept, and what is being recited starts again at its ayah in the new voice (still paused if it was). */
export function setReciter(reciter: string): void {
  const id = reciterOf(reciter).id;
  keepPrefs({ ...readerPrefs(), reciter: id });
  if (!state.queue) {
    publish({ ...state, reciter: id });
    return;
  }
  const paused = state.paused;
  void start({ ...state.queue, round: 0 }).then(() => {
    if (paused) pause();
  });
}

/** The speeds offered, in turn. */
export const RATES = [1, 1.25, 1.5, 0.75] as const;

/** The recitation's speed, kept as the reader's (lib/mushaf-place `rate`): now, and for every recitation after. */
export function setRate(rate: number): void {
  if (!SPEEDS.some((s) => s === rate)) return;
  rateRead = true;
  players.forEach((p) => p.setPlaybackRate(rate));
  publish({ ...state, rate });
  keepPrefs({ ...readerPrefs(), rate });
}

/** The player card's speed button: the next speed in turn. */
export function nextRate(): void {
  setRate(RATES[(RATES.indexOf(state.rate as (typeof RATES)[number]) + 1) % RATES.length]);
}

/** The speed recitations play at (Mushaf settings shows it). */
export const currentRate = () => (rateRead ? state.rate : readerPrefs().rate);

/** How many times each ayah is recited, in turn: once, 3, 5, 10. */
export function nextTimes(): void {
  if (!state.queue) return;
  const choices = [1, 3, 5, 10];
  const times = choices[(choices.indexOf(state.queue.times) + 1) % choices.length] ?? 1;
  publish({ ...state, queue: { ...state.queue, times, round: Math.min(state.queue.round, times - 1) } });
}

/** The ayah being recited at a time in the file, for anything that follows the clock rather than the queue. */
export const ayahAtTime = (r: SurahRecitation, ms: number) => surahRange(r.surah).start + ayahIndexAt(r.ayahs, ms);

/** The ayah's place, for the player card. */
export function useProgress(): Progress {
  return useSyncExternalStore(
    (l) => {
      progressListeners.add(l);
      return () => progressListeners.delete(l);
    },
    () => progress,
  );
}

/** The player's state, for a screen. */
export function usePlayer(): PlayerState {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => state,
  );
}
