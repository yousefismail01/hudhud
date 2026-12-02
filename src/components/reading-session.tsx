import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, StyleSheet, View } from 'react-native';

import { useCameBack } from '@/components/came-back';
import type { AyahRange } from '@/data/quran';
import type { Clock } from '@/lib/clock';
import { readTitle } from '@/lib/khatm';
import {
  activeAt,
  beginSession,
  discard as discardOf,
  finalize as finalizeOf,
  HEARTBEAT_MS,
  isCounting,
  isIdle,
  isLive,
  loadSession,
  newSessionId,
  type Offer,
  pause as pauseOf,
  reachTo,
  type ReadingSession,
  recover,
  resume as resumeOf,
  returned,
  sessionWriter,
  staleAt,
  stillReading,
  storeSession,
  suspend,
  toRead as toReadOf,
  toStop as toStopOf,
  touch as touchOf,
  type LoggedRow,
} from '@/lib/reading-session';
import { Button, Card } from '@/ui/core';
import { space } from '@/ui/tokens';
import { Txt } from '@/ui/type';

/**
 * The reading screen's session (lib/reading-session): held in state, written to the phone as the lib's comment says,
 * suspended in the background and counting again on a real return (`useCameBack`), and a session left unfinished
 * found once as the screen opens (`found`). Only a session this screen began or resumed (`session`) is discarded when
 * the screen goes (Close, confirmed); one found and left alone stays for next time.
 */
export function useReadingSession() {
  const [found, setFound] = useState<{ session: ReadingSession; offer: Offer } | null>(() => {
    const stored = loadSession();
    if (!stored) return null;
    const { session, offer } = recover(stored, Date.now());
    return offer ? { session, offer } : null;
  });
  const [session, setSession] = useState<ReadingSession | null>(null);
  const latest = useRef<ReadingSession | null>(null);
  const [writer] = useState(() => sessionWriter((s, t) => storeSession(s, t)));
  const [now, setNow] = useState(() => Date.now());

  const commit = useCallback(
    (next: ReadingSession | null, force = false) => {
      latest.current = next;
      setSession(next);
      setNow(Date.now());
      if (next) writer.save(next, force);
    },
    [writer],
  );
  const apply = useCallback(
    (step: (s: ReadingSession, t: number) => ReadingSession, force = false) => {
      const cur = latest.current;
      if (!cur) return;
      const next = step(cur, Date.now());
      if (next !== cur) commit(next, force);
    },
    [commit],
  );

  const counting = !!session && isCounting(session);
  // The clock shown, twice a second, and the heartbeat write while counting.
  useEffect(() => {
    if (!counting) return;
    const tick = setInterval(() => setNow(Date.now()), 500);
    const beat = setInterval(() => latest.current && writer.save(latest.current), HEARTBEAT_MS);
    return () => {
      clearInterval(tick);
      clearInterval(beat);
    };
  }, [counting, writer]);

  // The background: held and written at once. Inactive (Control Centre, an alert) is not leaving.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (status) => {
      if (status === 'background') apply(suspend, true);
    });
    return () => sub.remove();
  }, [apply]);
  useCameBack(() => {
    const cur = latest.current;
    if (!cur) return;
    // Away a day or more: offered to finish, as a session found on opening is.
    if (cur.status === 'in-progress' && cur.away && staleAt(cur, Date.now())) {
      const { session: held, offer } = recover(cur, Date.now());
      commit(null);
      storeSession(held, held.savedAt);
      if (offer) setFound({ session: held, offer });
      return;
    }
    apply(returned, true);
  });
  // The app's own mushaf opened over the screen: time there is reading.
  useFocusEffect(
    useCallback(() => {
      apply(stillReading);
      return () => apply(touchOf);
    }, [apply]),
  );
  // Leaving the screen (Close, confirmed): a session begun or resumed here is discarded; a finished one stays completed.
  useEffect(
    () => () => {
      writer.cancel();
      const cur = latest.current;
      if (cur && isLive(cur) && cur.status !== 'finalizing') storeSession(discardOf(cur, Date.now()), Date.now());
      else if (cur) storeSession(cur, Date.now());
    },
    [writer],
  );

  const begin = useCallback(
    (portion: { from: number; end: number; more: boolean; idleMs: number }) => {
      if (latest.current && isLive(latest.current)) return;
      setFound(null);
      commit(beginSession({ id: newSessionId(), ...portion, t: Date.now() }), true);
    },
    [commit],
  );
  /** The found session, taken up from its last checkpoint (not yet counting: Resume starts it). */
  const adopt = useCallback((): ReadingSession | null => {
    if (!found) return null;
    setFound(null);
    commit(found.session, true);
    return found.session;
  }, [found, commit]);
  const discardFound = useCallback(() => {
    if (!found) return;
    storeSession(discardOf(found.session, Date.now()), Date.now());
    setFound(null);
  }, [found]);

  const finalize = useCallback(
    async <R,>(send: (range: AyahRange, startedAt: number, seconds: number | null) => Promise<R | null>, logged: (s: ReadingSession) => Promise<readonly LoggedRow[]>) => {
      const cur = latest.current;
      if (!cur) return null;
      writer.cancel();
      try {
        const done = await finalizeOf(cur, {
          now: Date.now,
          save: (s) => {
            latest.current = storeSession(s, Date.now());
          },
          logged,
          send,
        });
        if (done) commit(done.session);
        return done;
      } catch (error) {
        if (latest.current) setSession(latest.current);
        throw error;
      }
    },
    [writer, commit],
  );

  const elapsed = session ? activeAt(session, Math.max(now, session.runFrom ?? 0)) : 0;
  // For the leave guard (components/timer-guard): the time held, as a paused clock.
  const clock: Clock = session && isLive(session) ? { started: session.startedAt, banked: elapsed, runFrom: null } : { started: 0, banked: 0, runFrom: null };
  return {
    session,
    found,
    elapsed,
    clock,
    state: !session || !isLive(session) ? ('idle' as const) : counting ? ('running' as const) : ('paused' as const),
    idle: !!session && isIdle(session, now),
    begin,
    adopt,
    discardFound,
    finalize,
    pause: () => apply(pauseOf, true),
    resume: () => apply(resumeOf, true),
    touch: () => apply(touchOf),
    toStop: () => apply(toStopOf, true),
    toRead: () => apply(toReadOf),
    reach: (ayah: number) => apply((s) => reachTo(s, ayah)),
  };
}

/** What a found session says: its stretch and time, or that it waits to be saved. */
export function unfinishedWords(s: ReadingSession, offer: Offer): { title: string; line: string; go: string } {
  const minutes = Math.round(s.banked / 60000);
  const stretch = readTitle({ start: s.from, end: s.reached ?? s.end });
  if (offer === 'resume') return { title: 'Reading in progress', line: minutes >= 1 ? `${stretch} · ${minutes} min so far` : stretch, go: 'Resume' };
  return { title: 'Reading not saved', line: 'Say where you stopped to save it, or discard it.', go: 'Finish' };
}

/** A session left unfinished, offered as the reading screen opens: take it up, or discard it. */
export function UnfinishedReading({ session, offer, onGo, onDiscard }: { session: ReadingSession; offer: Offer; onGo: () => void; onDiscard: () => void }) {
  const words = unfinishedWords(session, offer);
  return (
    <Card style={styles.card}>
      <View style={styles.text}>
        <Txt variant="card" accessibilityRole="header">
          {words.title}
        </Txt>
        <Txt variant="caption">{words.line}</Txt>
      </View>
      <Button kind="reading" label={words.go} onPress={onGo} />
      <Button kind="text" small label="Discard" accessibilityHint="Nothing from it is saved" onPress={onDiscard} />
    </Card>
  );
}

const styles = StyleSheet.create({
  card: { gap: space.m },
  text: { gap: space.xs },
});

