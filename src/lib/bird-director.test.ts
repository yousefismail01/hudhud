import {
  BIRD_EVENTS,
  BIRD_MOODS,
  fidgetsFor,
  isNight,
  isPropMood,
  nextFidget,
  peekFor,
  reactionFor,
  restingMood,
  shouldGreet,
  transitionFor,
} from '@/lib/bird-director';

const at = (hour: number) => new Date(2026, 10, 16, hour, 30);

describe('reactions', () => {
  it('follows the kit table for the recitation moments', () => {
    expect(reactionFor('ratingOpen')).toEqual([{ mood: 'listening', ms: null }]);
    expect(reactionFor('solid')[0]).toMatchObject({ mood: 'celebrate', gesture: 'jump' });
    expect(reactionFor('shaky')[0].mood).toBe('encourage');
    expect(reactionFor('forgot')[0]).toEqual({ mood: 'comfort', ms: 3200 });
    expect(reactionFor('welcome')[0].mood).toBe('wave');
  });

  it('ends the day asleep, and idle clears everything', () => {
    const day = reactionFor('dayDone');
    expect(day[day.length - 1]).toEqual({ mood: 'sleep', ms: null });
    expect(reactionFor('idle')).toEqual([]);
  });

  it('only ever holds a mood the last beat of a reaction', () => {
    for (const event of BIRD_EVENTS) {
      const beats = reactionFor(event);
      beats.slice(0, -1).forEach((beat) => expect(beat.ms).not.toBeNull());
    }
  });

  it('never reacts with a prop pose or the flight', () => {
    for (const event of BIRD_EVENTS) {
      for (const beat of reactionFor(event)) {
        expect(isPropMood(beat.mood)).toBe(false);
        expect(beat.mood).not.toBe('fly');
      }
    }
  });
});

describe('restingMood', () => {
  it('sleeps at night, on a rest day and once the day is done', () => {
    expect(restingMood({ now: at(23) })).toBe('sleep');
    expect(restingMood({ now: at(2) })).toBe('sleep');
    expect(restingMood({ now: at(10), restDay: true })).toBe('sleep');
    expect(restingMood({ now: at(10), dayDone: true, rescueWaiting: true })).toBe('sleep');
  });

  it('is determined when a rescue waits, else the screen’s own mood', () => {
    expect(restingMood({ now: at(10), rescueWaiting: true })).toBe('determined');
    expect(restingMood({ now: at(10) })).toBe('idle');
    expect(restingMood({ now: at(10), fallback: 'guide' })).toBe('guide');
  });

  it('draws the night line at 22:00 and 04:00', () => {
    expect(isNight(at(21))).toBe(false);
    expect(isNight(new Date(2026, 10, 16, 22, 0))).toBe(true);
    expect(isNight(new Date(2026, 10, 16, 4, 0))).toBe(false);
  });
});

describe('greeting', () => {
  it('waves once per local day', () => {
    expect(shouldGreet('2026-11-16', null)).toBe(true);
    expect(shouldGreet('2026-11-16', '2026-11-16')).toBe(false);
    expect(shouldGreet('2026-11-17', '2026-11-16')).toBe(true);
  });
});

describe('idle life', () => {
  it('gives excited, sleeping and prop poses no fidgets', () => {
    for (const mood of ['celebrate', 'sleep', 'fly', 'wave', 'reading', 'lantern', 'onNode'] as const) {
      expect(fidgetsFor(mood)).toEqual([]);
      expect(nextFidget(mood, null, () => 0.5)).toBeNull();
    }
  });

  it('waits 7 to 18 seconds and never repeats a fidget', () => {
    const lo = nextFidget('idle', null, () => 0)!;
    const hi = nextFidget('idle', null, () => 0.9999)!;
    expect(lo.wait).toBe(7000);
    expect(hi.wait).toBeLessThanOrEqual(18000);
    for (const last of fidgetsFor('idle')) {
      for (let r = 0; r < 1; r += 0.05) expect(nextFidget('idle', last, () => r)!.fidget).not.toBe(last);
    }
  });

  it('peeks only at a neighbouring pose', () => {
    expect(['listening', 'thinking', 'proud']).toContain(peekFor('idle', () => 0.5));
    expect(peekFor('celebrate', () => 0.5)).toBeNull();
  });
});

describe('transitions', () => {
  it('sizes the movement to the change', () => {
    expect(transitionFor('idle', 'thinking').kind).toBe('calm');
    expect(transitionFor('idle', 'celebrate').kind).toBe('big');
    expect(transitionFor('fly', 'idle').kind).toBe('land');
    expect(transitionFor('idle', 'fly').kind).toBe('takeoff');
    expect(transitionFor('proud', 'sleep').kind).toBe('settle');
    expect(transitionFor('idle', 'reading').kind).toBe('fade');
    expect(transitionFor('idle', 'wave').kind).toBe('lively');
  });

  it('squashes more for bigger changes', () => {
    expect(transitionFor('idle', 'celebrate').squash).toBeGreaterThan(transitionFor('idle', 'wave').squash);
    expect(transitionFor('idle', 'wave').squash).toBeGreaterThan(transitionFor('idle', 'thinking').squash);
  });

  it('covers every pair of moods', () => {
    for (const a of BIRD_MOODS) for (const b of BIRD_MOODS) expect(transitionFor(a, b).ms).toHaveLength(4);
  });
});
