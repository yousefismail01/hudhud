import { type ComponentRef, useRef, useState } from 'react';
import { type ScrollView, StyleSheet, View } from 'react-native';

import { RangePicker } from '@/components/range-picker';
import { type AyahRange, juzRange } from '@/data/quran';
import { titleOfRanges } from '@/lib/labels';
import { LOG_FAILED, loggedLine, type SessionKind, sessionKindOf, sessionMinutes } from '@/lib/log-session';
import type { Task } from '@/lib/plan';
import { router } from '@/lib/router';
import type { Confidence } from '@/lib/strength';
import { useStore } from '@/state/store';
import { SegmentedControl } from '@/ui/controls';
import { Button, feel } from '@/ui/core';
import { GroupedList, ListRow } from '@/ui/list';
import { SwitchRow } from '@/ui/rows';
import { RatingTiles } from '@/ui/rating-tiles';
import { Chips, Field, Page } from '@/ui/social';
import { announce, Notice } from '@/ui/states';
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
/** A stretch the screen was opened on (a juz's section, the mushaf, a deep link): the stretch is fixed, its kind chosen first. */
export type LogPrefill = { kind: LogKind; range: AyahRange };

/**
 * "Log a session" (lib/log-session): something recited or read away from the app today, recorded as
 * if it had been recited here (progress, History, noor, the streak), untimed. Every entry point comes
 * here (Today, a task's Mark as …, History, the Quran tab, a juz's section, the mushaf, the khatm):
 * one of today's tasks fills it in one tap (`prefill`, a task id of today's); a stretch chosen
 * elsewhere comes fixed (`stretch`); otherwise a surah and its ayahs, or a juz for reading.
 * The result is one line (lib/log-session `loggedLine`, a Notice, spoken), a failure `LOG_FAILED`.
 */
export function LogSession({ prefill, stretch, kind: opening, onDone = () => router.back() }: { prefill?: string; stretch?: LogPrefill | null; kind?: LogKind; onDone?: () => void }) {
  const { plan, logSession, logRead, deleteEntry, settings, khatm } = useStore();
  const hifz = settings.hifz !== false;
  // Opened for reading (the khatm's Log reading) or on a stretch: today's hifz tasks are not offered.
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
  // The one result line once it is logged: the form gives way to it, and the footer to Done.
  const [logged, setLogged] = useState<{ text: string; entry?: number } | null>(null);
  // The surah search, brought to the top of the page as it is used so its matches sit above the keyboard (Q-066).
  const scroller = useRef<ComponentRef<typeof ScrollView>>(null);
  const pickerAt = useRef(0);
  const toSearch = () => scroller.current?.scrollTo({ y: Math.max(0, pickerAt.current - space.m), animated: true });

  const byJuz = kind === 'read' && by === 'juz' && !stretch && !from;
  const ranges = from ? from.ranges : byJuz ? (juz ? [juzRange(juz)] : null) : range ? [range] : null;
  const typed = minutes.trim();
  const minutesOk = !typed || sessionMinutes(typed) !== null;
  const reading = kind === 'read';
  const ready = !!ranges && (reading || !!rating) && minutesOk;
  const kinds = hifz ? KINDS : KINDS.filter((k) => k.key === 'read');

  const failed = (message: string = LOG_FAILED) => {
    feel.error();
    setProblem(message);
  };
  const save = async () => {
    if (!ranges || busy) return;
    if (!reading && !rating) return;
    setBusy(true);
    setProblem(null);
    try {
      if (reading) {
        // Untimed, as any logged session: no pace sample.
        const result = await logRead(ranges[0], 0, null, { khatm: !!khatm.current && inKhatm });
        if (!result) return failed();
        feel.commit();
        setLogged({ text: loggedLine(titleOfRanges([result.range]), result.earned), entry: result.entry });
        return;
      }
      const result = await logSession({ kind: kind as SessionKind, ranges, rating: rating!, minutes: sessionMinutes(typed) });
      if (!result.ok) return failed(result.message);
      feel.rated(rating!);
      setLogged({ text: loggedLine(result.title, result.result.earned), entry: result.result.entry });
    } catch {
      failed();
    } finally {
      setBusy(false);
    }
  };

  // Undo deletes the entry just written (lib/rewind, as History's Delete): the form comes back as it was.
  const undo = async (entry: number) => {
    try {
      if ((await deleteEntry(entry)) === null) return failed();
      feel.select();
      announce('Undone');
      setLogged(null);
    } catch {
      setLogged(null);
      failed();
    }
  };

  if (logged) {
    return (
      <Page title="Log a session" onBack={onDone} close footer={<Button label="Done" onPress={onDone} />}>
        <Notice text={logged.text} tone="emerald" action={logged.entry !== undefined ? { label: 'Undo', onPress: () => void undo(logged.entry!) } : undefined} />
      </Page>
    );
  }

  return (
    <Page title="Log a session" onBack={onDone} close scrollRef={scroller} footer={<Button label="Log it" busy={busy} disabled={!ready} onPress={() => void save()} />}>
      <Txt variant="body" tone="muted">
        For recitation away from the app today.
      </Txt>
      <Notice text={problem ?? (!minutesOk ? 'Minutes: a number from 1 to 240.' : null)} />
      {pending.length > 0 ? (
        <GroupedList title="From today">
          {pending.map((task) => {
            const look = lookOf(task);
            const on = from?.id === task.id;
            return (
              <ListRow
                key={task.id}
                title={look.label}
                subtitle={task.title}
                selected={on}
                onPress={() => {
                  setFrom(on ? null : task);
                  if (!on) setKind(sessionKindOf(task));
                }}
              />
            );
          })}
        </GroupedList>
      ) : null}
      {stretch ? (
        <>
          <Txt variant="title" accessibilityRole="header">
            {titleOfRanges([stretch.range])}
          </Txt>
          {kinds.length > 1 ? (
            <View style={styles.part}>
              <Txt variant="micro" tone="muted" accessibilityRole="header">
                What
              </Txt>
              <Chips options={kinds} value={kind} onChange={setKind} tone={kind === 'new' ? 'gold' : kind === 'read' ? 'violet' : 'blue'} />
            </View>
          ) : null}
        </>
      ) : from ? null : (
        <>
          <View style={styles.part}>
            <Txt variant="micro" tone="muted" accessibilityRole="header">
              What
            </Txt>
            <Chips options={kinds} value={kind} onChange={setKind} tone={kind === 'new' ? 'gold' : kind === 'read' ? 'violet' : 'blue'} />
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
          {byJuz ? (
            <Chips options={JUZ_CHOICES} value={juz} onChange={setJuz} tone="violet" />
          ) : (
            <View onLayout={(e) => (pickerAt.current = e.nativeEvent.layout.y)}>
              <RangePicker onChange={setRange} onSearch={toSearch} />
            </View>
          )}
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
    </Page>
  );
}

const styles = StyleSheet.create({
  part: { gap: space.m },
});
