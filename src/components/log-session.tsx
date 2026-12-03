import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { RangePicker } from '@/components/range-picker';
import { type AyahRange, juzRange } from '@/data/quran';
import { factLine, noorText, titleOfRanges } from '@/lib/labels';
import { type SessionKind, sessionKindOf, sessionMinutes } from '@/lib/log-session';
import type { Task } from '@/lib/plan';
import { router } from '@/lib/router';
import type { Confidence } from '@/lib/strength';
import { useStore } from '@/state/store';
import { SegmentedControl } from '@/ui/controls';
import { Button, feel } from '@/ui/core';
import { SwitchRow } from '@/ui/list';
import { RatingTiles } from '@/ui/rating-tiles';
import { Sheet } from '@/ui/sheet';
import { Chips, Field, Group, Page, Row, Say } from '@/ui/social';
import { lookOf } from '@/ui/task-look';
import { space } from '@/ui/tokens';
import { Txt } from '@/ui/type';

/** The 30 juz, for reading a whole juz. */
const JUZ_CHOICES = Array.from({ length: 30 }, (_, i) => ({ key: i + 1, label: String(i + 1) }));

const KINDS = [
  { key: 'new', label: 'New lines' },
  { key: 'review', label: 'Review' },
  { key: 'read', label: 'Reading' },
] as const;

/** What a session is of: hifz (rated), or reading (never rated: the store's `logRead`). */
export type LogKind = SessionKind | 'read';
/** A stretch the screen was opened on (the path, a deep link): straight to "How did it go?". */
export type LogPrefill = { kind: LogKind; range: AyahRange };

/**
 * "Log a session" (lib/log-session): something recited away from the app today, recorded as
 * if it had been recited here (progress, History, noor, the streak), untimed. One of today's
 * tasks fills it in one tap; otherwise a surah and its ayahs. `prefill` is a task id of today's.
 */
export function LogSession({ prefill, stretch, kind: opening, onDone = () => router.back() }: { prefill?: string; stretch?: LogPrefill | null; kind?: LogKind; onDone?: () => void }) {
  const { plan, logSession, logRead, settings, khatm } = useStore();
  const hifz = settings.hifz !== false;
  // Opened for reading (the khatm's Log reading): today's hifz tasks are not offered.
  const pending = stretch || opening === 'read' ? [] : plan.filter((t) => !t.done);
  const [from, setFrom] = useState<Task | null>(() => pending.find((t) => t.id === prefill) ?? null);
  const [kind, setKind] = useState<LogKind>(stretch?.kind ?? (from ? sessionKindOf(from) : opening ?? (hifz ? 'review' : 'read')));
  const [range, setRange] = useState<AyahRange | null>(stretch?.range ?? null);
  // Reading may be a surah (and its ayahs) or a whole juz, and counts in the khatm going unless switched off.
  const [by, setBy] = useState<'surah' | 'juz'>('surah');
  const [juz, setJuz] = useState<number | null>(null);
  const [inKhatm, setInKhatm] = useState(true);
  const [rating, setRating] = useState<Confidence | null>(null);
  const [minutes, setMinutes] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [logged, setLogged] = useState<{ title: string; noor: number; streak: number } | null>(null);

  const byJuz = kind === 'read' && by === 'juz' && !stretch && !from;
  const ranges = from ? from.ranges : byJuz ? (juz ? [juzRange(juz)] : null) : range ? [range] : null;
  const typed = minutes.trim();
  const minutesOk = !typed || sessionMinutes(typed) !== null;
  const reading = kind === 'read';
  const ready = !!ranges && (reading || !!rating) && minutesOk;

  const save = async () => {
    if (!ranges || busy) return;
    if (reading) {
      setBusy(true);
      setProblem(null);
      try {
        // Untimed, as any logged session: no pace sample.
        const result = await logRead(ranges[0], 0, null, { khatm: !!khatm.current && inKhatm });
        if (!result) {
          feel.error();
          setProblem('Not saved. Try again.');
          return;
        }
        feel.commit();
        setLogged({ title: titleOfRanges([result.range]), noor: result.earned, streak: result.streak });
      } catch {
        setProblem('Not saved. Try again.');
      } finally {
        setBusy(false);
      }
      return;
    }
    if (!rating) return;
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
        For recitation away from the app today.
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
      {stretch ? (
        <Txt variant="title" accessibilityRole="header">
          {`${KINDS.find((k) => k.key === stretch.kind)?.label ?? ''} · ${titleOfRanges([stretch.range])}`}
        </Txt>
      ) : from ? null : (
        <>
          <View style={styles.part}>
            <Txt variant="micro" tone="muted" accessibilityRole="header">
              What
            </Txt>
            <Chips options={hifz ? KINDS : KINDS.filter((k) => k.key === 'read')} value={kind} onChange={setKind} tone={kind === 'new' ? 'gold' : kind === 'read' ? 'violet' : 'blue'} />
          </View>
          {reading ? (
            <SegmentedControl
              accessibilityLabel="Read by"
              options={[
                { value: 'surah', label: 'Surah' },
                { value: 'juz', label: 'Juz' },
              ]}
              value={by}
              onChange={setBy}
            />
          ) : null}
          {byJuz ? <Chips options={JUZ_CHOICES} value={juz} onChange={setJuz} tone="violet" /> : <RangePicker onChange={setRange} />}
        </>
      )}
      {reading && khatm.current ? (
        <SwitchRow label="Count in my khatm" hint="Fills in that part of your khatm." value={inKhatm} onChange={setInKhatm} />
      ) : null}
      {reading ? null : (
        <View style={styles.part}>
          <Txt variant="micro" tone="muted" accessibilityRole="header">
            How did it go?
          </Txt>
          <RatingTiles value={rating} onChange={setRating} size="compact" />
        </View>
      )}
      {reading ? null : <Field label="Minutes (optional)" placeholder="15" value={minutes} onChangeText={setMinutes} keyboardType="number-pad" maxLength={3} returnKeyType="done" />}
      <Sheet visible={!!logged} title="Logged" message={logged ? factLine(logged.title, noorText(logged.noor, true)) : undefined} onClose={onDone}>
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
