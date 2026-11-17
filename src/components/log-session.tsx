import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { RangePicker } from '@/components/range-picker';
import type { AyahRange } from '@/data/quran';
import { type SessionKind, sessionKindOf, sessionMinutes } from '@/lib/log-session';
import type { Task } from '@/lib/plan';
import { router } from '@/lib/router';
import type { Confidence } from '@/lib/strength';
import { useStore } from '@/state/store';
import { Button, feel } from '@/ui/core';
import { RatingTiles } from '@/ui/rating-tiles';
import { Sheet } from '@/ui/sheet';
import { Chips, Field, Group, Page, Row, Say } from '@/ui/social';
import { lookOf } from '@/ui/task-look';
import { space } from '@/ui/tokens';
import { Txt } from '@/ui/type';

const KINDS = [
  { key: 'new', label: 'New lines' },
  { key: 'review', label: 'Review' },
] as const;

/**
 * "Log a session" (lib/log-session): something recited away from the app today, recorded as
 * if it had been recited here (progress, History, noor, the streak), untimed. One of today's
 * tasks fills it in one tap; otherwise a surah and its ayahs. `prefill` is a task id of today's.
 */
export function LogSession({ prefill, onDone = () => router.back() }: { prefill?: string; onDone?: () => void }) {
  const { plan, logSession } = useStore();
  const pending = plan.filter((t) => !t.done);
  const [from, setFrom] = useState<Task | null>(() => pending.find((t) => t.id === prefill) ?? null);
  const [kind, setKind] = useState<SessionKind>(from ? sessionKindOf(from) : 'review');
  const [range, setRange] = useState<AyahRange | null>(null);
  const [rating, setRating] = useState<Confidence | null>(null);
  const [minutes, setMinutes] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [logged, setLogged] = useState<{ title: string; noor: number; streak: number } | null>(null);

  const ranges = from ? from.ranges : range ? [range] : null;
  const typed = minutes.trim();
  const minutesOk = !typed || sessionMinutes(typed) !== null;
  const ready = !!ranges && !!rating && minutesOk;

  const save = async () => {
    if (!ranges || !rating || busy) return;
    setBusy(true);
    setProblem(null);
    try {
      const result = await logSession({ kind, ranges, rating, minutes: sessionMinutes(typed) });
      if (!result.ok) {
        feel.error();
        setProblem(result.message);
        return;
      }
      feel.rated(rating);
      setLogged({ title: result.title, noor: result.result.earned, streak: result.result.streak });
    } catch {
      setProblem('Not saved. Try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Page title="Log a session" onBack={onDone} close footer={<Button label="Log it" busy={busy} disabled={!ready} onPress={() => void save()} />}>
      <Txt variant="body" tone="muted">
        Recited away from the app today? Add it here.
      </Txt>
      <Say notice={problem ? { text: problem, tone: 'coral' } : !minutesOk ? { text: 'Minutes: a number from 1 to 240.', tone: 'coral' } : null} />
      {pending.length > 0 ? (
        <Group title="From today">
          {pending.map((task) => {
            const look = lookOf(task);
            const on = from?.id === task.id;
            return (
              <Row
                key={task.id}
                title={look.label}
                sub={task.title}
                accessibilityLabel={`${look.label}, ${task.title}${on ? ', chosen' : ''}`}
                right={on ? <Txt variant="label" tone={look.tone}>Chosen</Txt> : undefined}
                onPress={() => {
                  setFrom(on ? null : task);
                  if (!on) setKind(sessionKindOf(task));
                }}
              />
            );
          })}
        </Group>
      ) : null}
      {from ? null : (
        <>
          <View style={styles.part}>
            <Txt variant="micro" tone="muted" accessibilityRole="header">
              What
            </Txt>
            <Chips options={KINDS} value={kind} onChange={setKind} tone={kind === 'new' ? 'gold' : 'blue'} />
          </View>
          <RangePicker onChange={setRange} />
        </>
      )}
      <View style={styles.part}>
        <Txt variant="micro" tone="muted" accessibilityRole="header">
          How did it go?
        </Txt>
        <RatingTiles value={rating} onChange={setRating} compact />
      </View>
      <Field label="Minutes (optional)" placeholder="15" value={minutes} onChangeText={setMinutes} keyboardType="number-pad" maxLength={3} returnKeyType="done" />
      <Sheet visible={!!logged} title="Logged" message={logged ? `${logged.title} · +${logged.noor} noor` : undefined} onClose={onDone}>
        {logged && logged.streak > 0 ? (
          <Txt variant="body" tone="muted">
            {logged.streak === 1 ? '1-day streak' : `${logged.streak}-day streak`}
          </Txt>
        ) : null}
        <Button label="Done" onPress={onDone} />
      </Sheet>
    </Page>
  );
}

const styles = StyleSheet.create({
  part: { gap: space.m },
});
