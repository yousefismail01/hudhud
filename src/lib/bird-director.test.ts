import {
  BIRD_EVENTS,
  BIRD_GESTURES,
  BIRD_MOODS,
  BLINKING_MOODS,
  fidgetsFor,
  GLIDE_FROM_MS,
  glides,
  LOOKING_MOODS,
  isNight,
  isPropMood,
  MEASURE_TRIES,
  nextFidget,
  peekFor,
  planEntry,
  planMove,
  reactionFor,
  restingMood,
  shouldGreet,
  tapReaction,
  transitionFor,
  usableRect,
} from '@/lib/bird-director';

const at = (hour: number) => new Date(2026, 10, 16, hour, 30);

describe('reactions', () => {
  it('follows the kit table for the recitation moments', () => {
    expect(reactionFor('ratingOpen')).toEqual([{ mood: 'listening', ms: null }]);
    expect(reactionFor('solid')[0]).toMatchObject({ mood: 'celebrate', gesture: 'jump' });
    expect(reactionFor('shaky')[0].mood).toBe('encourage');
    expect(reactionFor('forgot')[0]).toEqual({ mood: 'comfort', ms: 3200, gesture: 'droop' });
    expect(reactionFor('welcome')[0].mood).toBe('wave');
  });

  it('ends the day proud, never asleep on the podium, and idle clears everything', () => {
    const day = reactionFor('dayDone');
    expect(day[day.length - 1]).toEqual({ mood: 'proud', ms: null });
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
  it('sleeps at night and on a rest day; a finished day is proud', () => {
    expect(restingMood({ now: at(23) })).toBe('sleep');
    expect(restingMood({ now: at(2) })).toBe('sleep');
    expect(restingMood({ now: at(10), restDay: true })).toBe('sleep');
    expect(restingMood({ now: at(10), dayDone: true, rescueWaiting: true })).toBe('proud');
    expect(restingMood({ now: at(23), dayDone: true })).toBe('sleep');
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

  it('blinks and looks only where the frames are drawn', () => {
    for (const mood of BIRD_MOODS) {
      const f = fidgetsFor(mood);
      if (f.includes('doubleBlink')) expect(BLINKING_MOODS.has(mood)).toBe(true);
      if (f.includes('lookUp')) expect(LOOKING_MOODS.has(mood)).toBe(true);
    }
    for (const mood of ['guide', 'thinking', 'listening'] as const) expect(fidgetsFor(mood)).toEqual(expect.arrayContaining(['doubleBlink', 'lookUp']));
    // Proud's eye is closed in contentment: it blinks, it does not look round.
    expect(fidgetsFor('proud')).toContain('doubleBlink');
    expect(fidgetsFor('proud')).not.toContain('lookUp');
    // Every pose that looks can blink.
    for (const mood of LOOKING_MOODS) expect(BLINKING_MOODS.has(mood)).toBe(true);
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

describe('taps', () => {
  it('never repeats the last reaction, and a third tap startles him', () => {
    for (let r = 0; r < 1; r += 0.05) expect(tapReaction(1, 'hop', () => r).gesture).not.toBe('hop');
    expect(tapReaction(3, null, () => 0.5)).toEqual({ gesture: 'jump' });
  });

  it('never changes his pose', () => {
    for (let r = 0; r < 1; r += 0.05) expect(Object.keys(tapReaction(1, null, () => r))).toEqual(['gesture']);
  });

  it('only reacts with gestures the bird knows', () => {
    for (let r = 0; r < 1; r += 0.05) expect(BIRD_GESTURES).toContain(tapReaction(1, null, () => r).gesture);
  });
});

describe('measuring a slot', () => {
  it('waits for a slot to reach (nearly) full size', () => {
    expect(usableRect(null, 100)).toBe(false);
    expect(usableRect({ x: 50, y: 50, width: 0, height: 0 }, 100)).toBe(false); // a Pop at scale 0
    expect(usableRect({ x: 80, y: 80, width: 40, height: 40 }, 100)).toBe(false); // half popped in
    expect(usableRect({ x: 30, y: 30, width: 95, height: 95 }, 100)).toBe(true);
    expect(usableRect({ x: 30, y: 30, width: 108, height: 108 }, 100)).toBe(true); // spring overshoot
  });

  it('gives up after about a second of frames', () => {
    expect(MEASURE_TRIES).toBeGreaterThanOrEqual(30);
    expect(MEASURE_TRIES).toBeLessThanOrEqual(90);
  });
});

describe('flight plans', () => {
  const page = { x: 20, y: 40, width: 112, height: 112 };
  const right = { x: 260, y: 140, width: 112, height: 112 };
  const sheet = { x: 16, y: 600, width: 84, height: 84 };

  it('flies feet to feet and faces the way he goes', () => {
    const plan = planMove(page, right)!;
    expect(plan.dx).toBe(-240);
    expect(plan.dy).toBe(-100);
    expect(plan.mirror).toBe(false);
    expect(planMove(right, page)!.mirror).toBe(true);
  });

  it('scales between slot sizes and stays within its time bounds', () => {
    const plan = planMove(page, sheet)!;
    expect(plan.scale).toBeCloseTo(112 / 84);
    expect(plan.ms).toBeGreaterThanOrEqual(520);
    expect(plan.ms).toBeLessThanOrEqual(950);
    expect(plan.arc).toBeLessThanOrEqual(110);
  });

  it('hops to a near slot of the same size, flies anywhere else', () => {
    const near = planMove(page, { ...page, x: page.x + 150, y: page.y + 90 })!;
    expect(near.hop).toBe(true);
    expect(near.arc).toBeGreaterThan(0);
    expect(planMove(page, sheet)!.hop).toBeFalsy();
    expect(planMove(page, { ...page, y: page.y + 600 })!.hop).toBeFalsy();
  });

  it('does not fly a hop of a few points', () => {
    expect(planMove(page, { ...page, x: page.x + 10 })).toBeNull();
  });

  it('enters from beyond the named edge', () => {
    expect(planEntry('left', right, 430).dx).toBe(-(260 + 112) - 16);
    expect(planEntry('right', page, 430)).toMatchObject({ dx: 430 - 20 + 16, mirror: true });
    expect(planEntry('above', page, 430).dy).toBe(-(40 + 112) - 16);
  });

  it('glides on long flights and entrances, beats its wings on short ones', () => {
    expect(glides(planEntry('left', right, 430))).toBe(true);
    expect(glides(planMove(page, { ...page, y: page.y + 600 })!)).toBe(true);
    expect(glides(planMove(page, sheet)!)).toBe(planMove(page, sheet)!.ms >= GLIDE_FROM_MS);
    expect(glides(planMove(page, { ...page, x: page.x + 200, width: 90, height: 90 })!)).toBe(false);
  });
});
