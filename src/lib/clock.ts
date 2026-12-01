/**
 * A recitation timer that counts active time only: what ran before the last
 * pause is banked, the current run is added while it lasts. Leaving the app
 * pauses it (the screen calls `pause` when the app goes to the background), so
 * time away never counts. Pure, so the arithmetic is tested; the screens hold
 * one in state through `useActiveClock` (components/active-clock).
 */
export type Clock = {
  /** When the timer was first started (ms), or 0 if it never was. It decides the day the recitation counts for. */
  started: number;
  /** Active milliseconds banked before the current run. */
  banked: number;
  /** When the current run began, or null while paused or never started. */
  runFrom: number | null;
};

export const IDLE_CLOCK: Clock = { started: 0, banked: 0, runFrom: null };

export type ClockState = 'idle' | 'running' | 'paused';

export const clockState = (c: Clock): ClockState => (c.runFrom !== null ? 'running' : c.started ? 'paused' : 'idle');

/** Active milliseconds at `t`. A clock set back never makes a run negative. */
export const activeMs = (c: Clock, t: number): number => c.banked + (c.runFrom !== null ? Math.max(0, t - c.runFrom) : 0);

export const startClock = (c: Clock, t: number): Clock => (c.runFrom !== null ? c : { started: c.started || t, banked: c.banked, runFrom: t });

export const pauseClock = (c: Clock, t: number): Clock => (c.runFrom === null ? c : { started: c.started, banked: activeMs(c, t), runFrom: null });

/** A clock that already holds `ms` of active time, paused (a Lock in session handed on to the rating). */
export const heldClock = (started: number, ms: number): Clock =>
  ms > 0 && started > 0 ? { started, banked: ms, runFrom: null } : IDLE_CLOCK;

/** "4:07": minutes and seconds. */
export function clockText(ms: number): string {
  const total = Math.floor(ms / 1000);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

/** "4 minutes 7 seconds", for VoiceOver. */
export function spokenClock(ms: number): string {
  const total = Math.floor(ms / 1000);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m} minute${m === 1 ? '' : 's'} ${s} second${s === 1 ? '' : 's'}`;
}

/** Whether leaving now would lose timed work: the timer was started (running or paused) and holds more than 0 s. */
export const holdsTime = (c: Clock, t: number): boolean => c.started > 0 && activeMs(c, t) > 0;

/**
 * The one question asked before leaving a timed recitation or reading (Recite, Read; Lock in asks its own):
 * "Stop and lose 3 min?" with Keep going first. Under a minute it says "Stop the timer?".
 */
export function leaveTimerWords(ms: number): { title: string; keep: string; leave: string } {
  const minutes = Math.round(ms / 60000);
  return { title: minutes >= 1 ? `Stop and lose ${minutes} min?` : 'Stop the timer?', keep: 'Keep going', leave: 'Stop' };
}
