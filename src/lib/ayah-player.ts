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
 * Stop lets go of both files (`replace(null)`), not only pauses them: expo-audio remembers a player that a lost
 * route (headphones unplugged) paused and plays it again at the next return to the foreground once background
 * playback is off, which after Stop would be a recitation with no card to stop it. A play asked by a seek or a
 * load that lands after Stop, or after a newer start, is dropped (`epoch`). A file that does not load within
 * `LOAD_WAIT_MS`, or that the player reports an error for, is `failed` (paused, "needs a connection"); Play then
 * starts it again.
 *
 * While it plays, the audio session is the recitation's (heard with the ringer off, other audio paused, and on
 * in the background); when it stops, the interface sounds' own session (ui/sound.ts: silent with the ringer off,
 * mixing) is put back. The request for each file carries nothing about the reciter: a plain GET of a public file.
 *
 * Now Playing (lock screen, Control Center): the reciting player (`current`) is the lock screen's, with the ayah
 * ("Al-Baqarah, ayah 5", or "Bismillah" while it plays), the reciter's name and "Hudhud". It is told only when one of
 * those changes (from `publish` and wherever `current` changes hands, `takeTurn`), never per clock report; when `current`
 * changes, the new player takes the lock screen (only one player holds it). Stop clears it. The picture is the app's
 * mark, bundled (assets/images/now-playing.png, the icon at 600 px): expo-audio loads artwork from a URL, so it is
 * given the bundled file's own (`findArtwork`, a file on the phone: nothing is fetched), and the lock screen is told
 * again once that is known. expo-audio's lock screen acts on the native player itself and
 * tells JS nothing: play/pause and the scrubber come from it. A pause or play from there is learned
 * from the player's reports (`fromOutside`: a playing ↔ paused turn the app did not make), and a jump on the scrubber
 * by the clock: the queue follows it back or on when each ayah is recited once.
 *
 * Previous / next ayah from the lock screen: expo-audio wires next/previous track for a playlist only, so the app's own
 * module (modules/now-playing-commands, iOS) shows ⏮ ⏭ and hides the ±seek buttons. expo-audio turns them off again
 * whenever it (re)takes the lock screen (`setActiveForLockScreen`, `updateLockScreenMetadata`), so `nowPlaying` enables
 * them after each of those, and disables them once the lock screen is cleared. ⏭ is `next()`: the next ayah, or past
 * the basmala. ⏮ is the ayah before, from its start (not this ayah again, as the card's Back is once past an ayah's
 * first seconds), or the basmala again while it plays. Without the module (Expo Go, Jest, Android) there are no track
 * buttons; play/pause and the scrubber are expo-audio's either way.
 */
import { Asset } from 'expo-asset';
import { type AudioLockScreenOptions, type AudioPlayer, type AudioStatus, createAudioPlayer, setAudioModeAsync } from 'expo-audio';
import { useSyncExternalStore } from 'react';

import commands from '../../modules/now-playing-commands';

import { ayahRef, type AyahRange, surahRange } from '@/data/quran';

import { holdSession } from './audio-session';
import { ayahIndexAt, basmalaIn, inQueue, nextAyah, opensWithBasmala, playsOn, previousAyah, type Queue, queueOf, reciterOf, stepQueue } from './audio-reciters';
import { setFlightGauge } from './flight-recorder';
import { keepPrefs, readerPrefs, SPEEDS } from './mushaf-place';
import { recitationOf, type SurahRecitation } from './recitations';
import { keptAyahUri, keptSurahUri } from './surah-audio';

/** `reciter`: the reader's choice. `basmala`: the basmala before `queue.ayah` (a surah's first) is being recited. */
export type PlayerState = { queue: Queue | null; basmala: boolean; reciter: string; paused: boolean; failed: boolean; rate: number };

let state: PlayerState = { queue: null, basmala: false, reciter: '', paused: false, failed: false, rate: 1 };
const listeners = new Set<() => void>();
const publish = (next: PlayerState) => {
  // Moved on to another ayah: its surah's basmala is recited again when the recitation comes back to its first.
  if (basmalaFor !== null && next.queue && next.queue.ayah !== basmalaFor) basmalaFor = null;
  state = next;
  nowPlaying();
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
const waiting: ({ ms: number; play: boolean; epoch: number } | null)[] = [null, null];
/** How long a file may take to load before the recitation is said to have failed. */
export const LOAD_WAIT_MS = 15000;
let loadTimer: ReturnType<typeof setTimeout> | null = null;
function clearLoadTimer() {
  if (loadTimer) clearTimeout(loadTimer);
  loadTimer = null;
}
/** The file the recitation waits for did not come: paused and `failed`, until Play starts it again. */
function loadFailed(i: number) {
  clearLoadTimer();
  if (i !== current || !state.queue || !waiting[i]) return;
  waiting[i] = null;
  loaded[i] = null;
  // The basmala that did not come is still owed: Play recites it.
  if (state.basmala || clip) basmalaFor = null;
  publish({ ...state, failed: true, paused: true });
}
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
  own();
  sought[i] = { ms, by: Date.now() + SEEK_WAIT_MS };
  return players[i].seekTo(ms / 1000, 0, 0);
}

/** The surah being recited in the current player, or null while the basmala from Al-Fatihah plays. */
let rec: SurahRecitation | null = null;
/** The basmala from Al-Fatihah: it ends at `end` ms, then `then` (the surah, loaded in the other player) plays from `at`, ayah `index`. */
let clip: { voice: SurahRecitation; from: number; end: number; then: SurahRecitation; at: number; index: number } | null = null;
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

/**
 * One voice at a time: player `i` plays and the other is paused first, whatever it held (a reciter changed while
 * the other player still had the last one's file must never be heard under the new one).
 */
function only(i: number) {
  players[1 - i]?.pause();
  players[i].play();
}

function makePlayer(i: number): AudioPlayer {
  const p = createAudioPlayer(null, { updateInterval: 100 });
  p.addListener('playbackStatusUpdate', (status) => {
    const pending = waiting[i];
    if (pending && status.isLoaded) {
      waiting[i] = null;
      if (i === current) clearLoadTimer();
      void seek(i, pending.ms).then(() => {
        own();
        if (pending.play && i === current && state.queue && !state.paused && pending.epoch === epoch) only(i);
      });
      return;
    }
    if (pending && status.error) {
      loadFailed(i);
      return;
    }
    const was = wasPlaying[i];
    wasPlaying[i] = !!status.playing;
    // The player whose turn it is not is never heard: one found playing (a play that landed after the turn passed) is paused.
    if (i !== current && status.playing) {
      p.pause();
      return;
    }
    if (i !== current || !state.queue || waiting[i]) return;
    fromOutside(status, was);
    const ms = (status.currentTime ?? 0) * 1000;
    if (!settled(i, ms) && !status.didJustFinish) return;
    tick(ms, !!status.didJustFinish, (status.duration ?? 0) * 1000);
  });
  return p;
}

/** Until when a play, pause or seek the app made may still be reported: a turn then is the app's, not the lock screen's. */
let ownUntil = 0;
const OWN_MS = 2000;
const own = () => {
  ownUntil = Date.now() + OWN_MS;
};
/** Whether each player's last report said it was playing. */
const wasPlaying = [false, false];

/** A play or pause from the lock screen or Control Center (it acts on the native player): the state follows it. */
function fromOutside(status: AudioStatus, was: boolean) {
  if (Date.now() < ownUntil || !status.isLoaded || status.didJustFinish || status.isBuffering) return;
  if (status.playing && !was && state.paused) {
    publish({ ...state, paused: false });
    return;
  }
  const atEnd = status.duration > 0 && status.currentTime >= status.duration - 0.5;
  if (!status.playing && was && !state.paused && status.timeControlStatus === 'paused' && !atEnd) publish({ ...state, paused: true });
}

/** The lock screen's controls: play/pause and the scrubber (expo-audio's); ⏮ ⏭ are the module's (see the doc comment). */
const LOCK_OPTIONS: AudioLockScreenOptions = { showNextTrack: false, showPreviousTrack: false, showSeekForward: false, showSeekBackward: false };
/** ⏮ ⏭ from the lock screen, listened to once (the module outlives every recitation). */
let heard = false;
function listen() {
  if (heard || !commands) return;
  heard = true;
  commands.addListener('onNext', () => next());
  commands.addListener('onPrevious', () => back(true));
}
/** The lock screen's picture as a file on the phone, once found; null until then, and for good if it cannot be. */
let artwork: string | null = null;
let artworkAsked = false;
function findArtwork() {
  if (artworkAsked) return;
  artworkAsked = true;
  try {
    const asset = Asset.fromModule(require('../../assets/images/now-playing.png'));
    asset
      .downloadAsync()
      .then(() => {
        artwork = asset.localUri ?? null;
        if (artwork) nowPlaying();
      })
      .catch(() => {});
  } catch {
    // No picture: the words are still shown.
  }
}
/** What the lock screen shows now, and which player holds it. */
let shown: { player: number; title: string; artist: string; artwork: string | null } | null = null;

/** Tells the lock screen what is recited, when that or the reciting player changed; clears it once nothing is. */
function nowPlaying() {
  if (!players.length) return;
  try {
    if (!state.queue) {
      if (shown) {
        players[shown.player].clearLockScreenControls();
        commands?.disable();
      }
      shown = null;
      return;
    }
    const { surah, ayah } = ayahRef(state.queue.ayah);
    const title = state.basmala ? 'Bismillah' : `${surah.en}, ayah ${ayah}`;
    const artist = reciterOf(state.reciter).name;
    findArtwork();
    if (shown && shown.player === current && shown.title === title && shown.artist === artist && shown.artwork === artwork) return;
    const metadata = { title, artist, albumTitle: 'Hudhud', ...(artwork ? { artworkUrl: artwork } : {}) };
    if (shown?.player === current) players[current].updateLockScreenMetadata(metadata);
    else players[current].setActiveForLockScreen(true, metadata, LOCK_OPTIONS);
    listen();
    commands?.enable();
    shown = { player: current, title, artist, artwork };
  } catch {
    // The lock screen is a courtesy: the recitation goes on without it.
  }
}

/** Player `i` recites from now on (and takes the lock screen). */
function takeTurn(i: number) {
  current = i;
  nowPlaying();
}

function ensurePlayers() {
  if (!players.length) players = [makePlayer(0), makePlayer(1)];
}

/** Loads ayah `index`'s file into player `i` (unless it has it) and puts it at `ms`, playing once there if `play`. */
function cue(i: number, r: SurahRecitation, ms: number, play: boolean, index: number) {
  const p = players[i];
  const key = keyOf(r, index);
  own();
  p.setPlaybackRate(state.rate);
  const mine = epoch;
  if (i === current) clearLoadTimer();
  if (loaded[i] === key && p.isLoaded) {
    waiting[i] = null;
    void seek(i, ms).then(() => {
      if (play && i === current && state.queue && !state.paused && mine === epoch) only(i);
    });
    return;
  }
  // The file is already on its way into this player (readied while the basmala or the ayah before played): the
  // seek waits for that load. Asking for it again would begin the load anew, a silence after the basmala for as
  // long as the surah's file takes to come a second time.
  const coming = loaded[i] === key;
  p.pause();
  loaded[i] = key;
  sought[i] = null;
  waiting[i] = { ms, play, epoch: mine };
  if (!coming) p.replace({ uri: uriOf(r, index) });
  if (i === current) loadTimer = setTimeout(() => loadFailed(i), LOAD_WAIT_MS);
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
    takeTurn(other);
  }
  cue(current, r, 0, !state.paused, index);
  preloadAyah(r, index + 1);
}

/** The clock moved in the reciting player: the basmala ends, an ayah ends (on, again, or done), or the file ends. */
function tick(ms: number, ended: boolean, fileMs: number) {
  const queue = state.queue;
  if (!queue) return;
  if (clip) {
    // Ayah by ayah the basmala is a file of its own with no end timed: its length is the file's (0 until known).
    publishProgress({ time: Math.max(0, ms / 1000), duration: (clip.voice.files ? fileMs : clip.end) / 1000 });
    if (ms >= clip.end || ended) {
      const { then, at, index } = clip;
      clip = null;
      players[current].pause();
      takeTurn(1 - current);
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
  if (queue.times === 1 && there > index + 1 && inOneRun(queue, there - index) && ms < rec.ayahs[there][1]) {
    publish({ ...state, queue: { ...queue, ayah: queue.ayah + (there - index), round: 0 } });
    if (there + 1 === rec.ayahs.length) readyNextSurah(state.queue!);
    return;
  }
  // The clock well before this ayah (the lock screen's scrubber, dragged back): the queue goes back with it.
  // With stretches, only to an ayah the queue recites: never into the ayahs between them (E2).
  if (queue.times === 1 && there < index && ms < from - 1000 && queue.ayah - (index - there) >= 1 && inQueue(queue, queue.ayah - (index - there))) {
    basmalaFor = null;
    publish({ ...state, queue: { ...queue, ayah: queue.ayah - (index - there), round: 0 } });
    return;
  }
  publishProgress({ time: Math.max(0, (ms - from) / 1000), duration: (to - from) / 1000 });
  // A gap after an ayah belongs to it; the next ayah begins at its own start.
  const next = rec.ayahs[index + 1];
  const done = ended || ms >= (next ? next[0] : to);
  if (!done && ms < to) return;
  // Playing on into the next ayah of the queue: wait for its start. At a stretch's end the file must not play on into ayahs apart.
  if (!done && !(queue.round + 1 < queue.times) && playsOn(queue) && next) return;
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
  if (!playsOn(queue)) return;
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
  // An older start's deadline must not fail this one while its timings are read.
  clearLoadTimer();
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
    takeTurn(1 - current);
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
  clip = { voice: fatihah, from: bFrom, end: bTo, then: r, at, index };
  cue(current, fatihah, bFrom, true, 0);
  cue(1 - current, r, at, false, index);
}

/** The saved speed (Mushaf settings) is read once, at the first recitation. */
let rateRead = false;

/** True when the `steps` ayahs after the queue's follow it in the mushaf, each in the queue (the file playing on reaches them in order). */
function inOneRun(queue: Queue, steps: number): boolean {
  let q: Queue = queue;
  for (let i = 0; i < steps; i++) {
    if (!playsOn(q)) return false;
    q = { ...q, ayah: nextAyah(q)!, round: 0 };
  }
  return true;
}

/** Recites from `from` through `to`, each ayah `times` times, in the reader's chosen reciter. */
export function play(from: number, to: number, times = 1): void {
  playQueue({ ayah: from, end: Math.max(from, to), times: Math.max(1, times), round: 0 });
}

/**
 * Recites exactly `stretches`, in their order (a task's stretches, as Recite shows them: E2), from ayah `from` when
 * given. The ayahs between stretches are never recited.
 */
export function playStretches(stretches: readonly AyahRange[], times = 1, from?: number): void {
  const queue = queueOf(stretches, times, from);
  if (queue) playQueue(queue);
}

/** Recites a queue as built, with `play`'s session set-up ("Try again" replays the queue as it was). */
export function playQueue(queue: Queue): void {
  if (!rateRead) {
    rateRead = true;
    publish({ ...state, rate: readerPrefs().rate });
  }
  // Recitation keeps going with the screen locked or another app in front (UIBackgroundModes audio, app.json).
  holdSession(true);
  void setAudioModeAsync({ playsInSilentMode: true, interruptionMode: 'doNotMix', shouldPlayInBackground: true, allowsRecording: false }).catch(() => {});
  void start(queue);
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
  own();
  players[current]?.pause();
  publish({ ...state, paused: true });
}

export function resume(): void {
  if (!state.queue) return;
  // After a file that did not come: the same ayah, asked for again.
  if (state.failed) {
    void start({ ...state.queue });
    return;
  }
  own();
  publish({ ...state, paused: false });
  if (!waiting[current] && players[current]) only(current);
}

export function stop(): void {
  epoch++;
  own();
  players.forEach((p) => p.pause());
  clip = null;
  basmalaFor = null;
  waiting[0] = waiting[1] = null;
  sought[0] = sought[1] = null;
  clearLoadTimer();
  publish({ ...state, queue: null, basmala: false, paused: false, failed: false });
  // Let go of the files (see the doc comment): nothing is left for expo-audio to play again by itself.
  players.forEach((p, i) => {
    loaded[i] = null;
    try {
      p.replace(null);
    } catch {
      // A player that cannot be emptied is still paused.
    }
  });
  rec = null;
  holdSession(false);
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
  back(false);
}

/**
 * Back: the basmala again while it plays; else the ayah before from its start (`before`: the lock screen's ⏮,
 * always), or this ayah's start past its first seconds (the card's Back). At Al-Fatihah 1:1, its start.
 */
function back(before: boolean) {
  const queue = state.queue;
  if (!queue) return;
  if (clip) {
    if (before) cue(current, clip.voice, clip.from, !state.paused, 0);
    return;
  }
  if (!rec) return;
  const index = indexOf(rec, queue.ayah);
  const prior = previousAyah(queue);
  if ((!before && progress.time > 2) || prior === null || state.basmala) {
    cue(current, rec, state.basmala ? 0 : atOf(rec, index), !state.paused, index);
    return;
  }
  const back = { ...queue, ayah: prior, round: 0 };
  // The ayah before in the same surah's file, just before this one: cued there; anything else starts afresh.
  if (index > 0 && prior === queue.ayah - 1) {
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
