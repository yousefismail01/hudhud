/**
 * The mushaf's recitation player (lib/audio-reciters.ts): one player for the app, streaming a queue of ayahs one
 * file at a time, each `times` times, and saying which ayah is being recited so the page can mark it and turn.
 *
 * While it plays, the audio session is the recitation's (heard with the ringer off, other audio paused, and on
 * in the background);
 * when it stops, the interface sounds' own session (ui/sound.ts: silent with the ringer off, mixing) is put
 * back. The request for each file carries nothing about the reciter: a plain GET of a public file.
 */
import { type AudioPlayer, createAudioPlayer, setAudioModeAsync } from 'expo-audio';
import { useSyncExternalStore } from 'react';

import { ayahAudioUrl, type Queue, stepQueue } from './audio-reciters';
import { keptAyahUri } from './surah-audio';

export type PlayerState = { queue: Queue | null; reciter: string; paused: boolean; failed: boolean; rate: number };

let state: PlayerState = { queue: null, reciter: '', paused: false, failed: false, rate: 1 };
const listeners = new Set<() => void>();
const publish = (next: PlayerState) => {
  state = next;
  listeners.forEach((l) => l());
};

let player: AudioPlayer | null = null;

/** Where the ayah being recited is, in seconds: its own store, so only the player card redraws four times a second. */
export type Progress = { time: number; duration: number };
let progress: Progress = { time: 0, duration: 0 };
const progressListeners = new Set<() => void>();
const publishProgress = (next: Progress) => {
  progress = next;
  progressListeners.forEach((l) => l());
};

function ensurePlayer(): AudioPlayer {
  if (player) return player;
  player = createAudioPlayer(null, { updateInterval: 250 });
  player.addListener('playbackStatusUpdate', (status) => {
    if (status.currentTime !== progress.time || status.duration !== progress.duration) publishProgress({ time: status.currentTime ?? 0, duration: status.duration ?? 0 });
    if (!status.didJustFinish || !state.queue) return;
    const next = stepQueue(state.queue);
    if (next) start(next, state.reciter);
    else stop();
  });
  return player;
}

function start(queue: Queue, reciter: string) {
  const p = ensurePlayer();
  publish({ queue, reciter, paused: false, failed: false, rate: state.rate });
  publishProgress({ time: 0, duration: 0 });
  try {
    // A surah kept on the phone (lib/surah-audio) plays from there; otherwise the ayah is streamed.
    p.replace({ uri: keptAyahUri(reciter, queue.ayah) ?? ayahAudioUrl(reciter, queue.ayah) });
    p.setPlaybackRate(state.rate);
    p.play();
  } catch {
    publish({ ...state, failed: true, paused: true });
  }
}

/** Recites from `from` through `to`, each ayah `times` times. */
export function play(from: number, to: number, reciter: string, times = 1): void {
  // Recitation keeps going with the screen locked or another app in front (UIBackgroundModes audio, app.json).
  void setAudioModeAsync({ playsInSilentMode: true, interruptionMode: 'doNotMix', shouldPlayInBackground: true, allowsRecording: false }).catch(() => {});
  start({ ayah: from, end: Math.max(from, to), times: Math.max(1, times), round: 0 }, reciter);
}

export function pause(): void {
  player?.pause();
  publish({ ...state, paused: true });
}

export function resume(): void {
  if (!state.queue) return;
  player?.play();
  publish({ ...state, paused: false });
}

export function stop(): void {
  player?.pause();
  publish({ ...state, queue: null, paused: false });
  void setAudioModeAsync({ playsInSilentMode: false, interruptionMode: 'mixWithOthers', shouldPlayInBackground: false, allowsRecording: false }).catch(() => {});
}

/** Skips to the next ayah (or ends). */
export function next(): void {
  if (!state.queue) return;
  const q = { ...state.queue, round: state.queue.times - 1 };
  const after = stepQueue(q);
  if (after) start(after, state.reciter);
  else stop();
}

/** Back to the ayah before (or the start of this one, past its first seconds). */
export function previous(): void {
  if (!state.queue) return;
  if (progress.time > 2 || state.queue.ayah <= 1) {
    player?.seekTo(0);
    return;
  }
  start({ ...state.queue, ayah: state.queue.ayah - 1, round: 0 }, state.reciter);
}

/** Another reciter for what is being recited: the ayah in hand starts again in the new voice (still paused if it was). */
export function setReciter(reciter: string): void {
  if (!state.queue) {
    publish({ ...state, reciter });
    return;
  }
  const paused = state.paused;
  start({ ...state.queue, round: 0 }, reciter);
  if (paused) pause();
}

/** The speeds offered, in turn. */
export const RATES = [1, 1.25, 1.5, 0.75] as const;

export function nextRate(): void {
  const rate = RATES[(RATES.indexOf(state.rate as (typeof RATES)[number]) + 1) % RATES.length];
  player?.setPlaybackRate(rate);
  publish({ ...state, rate });
}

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
