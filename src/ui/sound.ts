import { type AudioPlayer, createAudioPlayer, setAudioModeAsync } from 'expo-audio';
import { AccessibilityInfo, AppState } from 'react-native';

import { sessionHeld } from '@/lib/audio-session';

/**
 * The app's interface sounds (assets/sounds, built by scripts/build-sounds.py: original,
 * synthesized). Screens never call this: they ask `feel` (ui/core) for a piece of feedback
 * and get the haptic and the sound that belong together.
 *
 * Every play is fire and forget: nothing here throws, blocks or waits. A sound that failed
 * to load is simply silent. The session is iOS's ambient category (`playsInSilentMode: false`
 * with `mixWithOthers`): it follows the silent switch, mixes with whatever else is playing (a
 * Quran recording in another app keeps playing at its own volume) and never ducks or pauses it.
 * Nothing plays unless the app is in the foreground, and nothing while a recitation holds the session
 * (lib/audio-session: it is the recitation's own then, heard with the ringer off and not mixing).
 */
const FILES = {
  tap: require('../../assets/sounds/tap.wav'),
  select: require('../../assets/sounds/select.wav'),
  toggle: require('../../assets/sounds/toggle.wav'),
  start: require('../../assets/sounds/start.wav'),
  pause: require('../../assets/sounds/pause.wav'),
  done: require('../../assets/sounds/done.wav'),
  solid: require('../../assets/sounds/solid.wav'),
  shaky: require('../../assets/sounds/shaky.wav'),
  forgot: require('../../assets/sounds/forgot.wav'),
  error: require('../../assets/sounds/error.wav'),
  task: require('../../assets/sounds/task.wav'),
  day: require('../../assets/sounds/day.wav'),
  streak: require('../../assets/sounds/streak.wav'),
  freeze: require('../../assets/sounds/freeze.wav'),
  level: require('../../assets/sounds/level.wav'),
  khatm: require('../../assets/sounds/khatm.wav'),
} as const;

export type SoundName = keyof typeof FILES;

/** Taps come quickly: two players each, used in turn, so a second tap never cuts the first off. */
const VOICES: Partial<Record<SoundName, number>> = { tap: 2, select: 2, toggle: 2 };

/** With VoiceOver speaking, the long rewards give way to a short one, so they never talk over it. */
const SHORT_FOR_READER: Partial<Record<SoundName, SoundName>> = { day: 'solid', khatm: 'solid', level: 'solid', freeze: 'solid', streak: 'solid', task: 'solid' };

const pools: Partial<Record<SoundName, AudioPlayer[]>> = {};
const turn: Partial<Record<SoundName, number>> = {};
let loaded = false;
let on = true;
let reader = false;

/** Sets the audio session and loads every sound, once, at startup. Safe to call again. */
export function preloadSounds() {
  if (loaded) return;
  loaded = true;
  setAudioModeAsync({ playsInSilentMode: false, interruptionMode: 'mixWithOthers', shouldPlayInBackground: false, allowsRecording: false }).catch(() => {});
  for (const name of Object.keys(FILES) as SoundName[]) {
    try {
      pools[name] = Array.from({ length: VOICES[name] ?? 1 }, () => {
        const player = createAudioPlayer(FILES[name]);
        // Rewound as soon as it ends, so the next play starts at once rather than after a seek.
        player.addListener('playbackStatusUpdate', (status) => {
          if (status.didJustFinish) rewind(player).catch(() => {});
        });
        return player;
      });
    } catch {
      // A sound that cannot load stays silent; the rest still play.
    }
  }
  AccessibilityInfo.isScreenReaderEnabled()
    .then((value) => (reader = value))
    .catch(() => {});
  AccessibilityInfo.addEventListener('screenReaderChanged', (value) => (reader = value));
}

/** The Sounds setting. Off, nothing plays. */
export function setSoundsOn(value: boolean) {
  on = value;
}

const rewind = (player: AudioPlayer) => player.seekTo(0, 0, 0);

/** Plays a sound now, from its start. Never throws; silent when off, not loaded, or in the background. */
export function playSound(name: SoundName) {
  if (!on || !loaded || sessionHeld() || AppState.currentState !== 'active') return;
  const chosen = (reader && SHORT_FOR_READER[name]) || name;
  const pool = pools[chosen];
  if (!pool || pool.length === 0) return;
  const index = (turn[chosen] ?? 0) % pool.length;
  turn[chosen] = index + 1;
  const player = pool[index];
  try {
    // Already playing: back to its start, still playing. Ended but not yet rewound: rewind, then play.
    if (player.playing) rewind(player).catch(() => {});
    else if (player.currentTime > 0.005) rewind(player).then(() => player.play(), () => {});
    else player.play();
  } catch {
    // Quiet on any failure: feedback never breaks the screen.
  }
}
