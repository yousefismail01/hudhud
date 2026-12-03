import { SymbolView } from 'expo-symbols';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Modal, Platform, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Rise } from '@/components/motion';
import type { Result } from '@/lib/social/api';
import type { MemberEntry } from '@/lib/social/decode';
import { cellLine, cellWord, countWord, juzActions, type KhatmCell, khatmCells, khatmCount, khatmToCelebrate, khatmWords, mineWord, readSeen, withSeen } from '@/lib/social/khatm-board';
import { ASK, dateWord, refusalOf } from '@/lib/social/words';
import { shiftDay } from '@/lib/strength';
import type { SocialScreen } from '@/state/social-screen';
import { ProgressBar } from '@/ui/stats';
import { actionMenu } from '@/ui/action-menu';
import { Art, Glow } from '@/ui/art';
import { Avatar } from '@/ui/avatar';
import { Confetti } from '@/ui/confetti';
import { confirm } from '@/ui/confirm';
import { Button, Card, feel, IconButton, Lipped } from '@/ui/core';
import { ordinal, shareLine, shareMessage } from '@/lib/share-card';
import { ShareCorner } from '@/ui/share-card';
import { Choice, Sheet } from '@/ui/sheet';
import { Chips, Glyph, nameOf, Say } from '@/ui/social';
import { useAct, useLoad } from '@/ui/social-hooks';
import { color, hue, margin, outline, readHue, space, useLines } from '@/ui/tokens';
import { face, Txt } from '@/ui/type';

const SEEN_KEY = 'hudhud.groupKhatmSeen';
const FINISH = [
  { key: 0, label: 'No date' },
  { key: 29, label: '29 days' },
  { key: 60, label: '2 months' },
  { key: 90, label: '3 months' },
] as const;

/** Finished khatms already celebrated on this phone (the session's key-value store; quiet when it is not there). */
function loadSeen(): string[] {
  try {
    return readSeen(globalThis.localStorage?.getItem(SEEN_KEY));
  } catch {
    return [];
  }
}
function saveSeen(seen: string[]) {
  try {
    globalThis.localStorage?.setItem(SEEN_KEY, JSON.stringify(seen));
  } catch {
    // Not saved: the moment may show once more.
  }
}

/** What the server said instead of doing it, for the khatm's own answers; the rest are the usual words. */
const refused = (status: string, kind: 'group' | 'class') =>
  status === 'taken' ? 'Someone just took it.' : status === 'done' ? 'It’s already read.' : status === 'open' ? 'One is already going.' : status === 'none' ? 'That juz isn’t yours.' : refusalOf(status, kind);

type Props = {
  screen: SocialScreen;
  group: { id: string; name: string; kind: 'group' | 'class' };
  /** The members the viewer can see: who a juz can be given to. */
  members: MemberEntry[];
  /** Listed for anyone to find: only then does a shared card carry the group's name. */
  isPublic?: boolean;
};

/**
 * A group's khatm: the 30 juz shared out among its members, each marking
 * their own read. The board shows read / taken (with the reader's avatar) /
 * open, and the count. Owners and admins start it, share out, give a stuck
 * juz to someone else, and may end it. It is the group's own: nothing here
 * moves the reciter's own khatm or their log.
 */
export function GroupKhatm({ screen, group, members, isPublic = false }: Props) {
  const { social, today } = screen;
  const { groupKhatm, ops } = social;
  const load = useLoad(useCallback((fresh: boolean) => groupKhatm(group.id, fresh), [groupKhatm, group.id]));
  const act = useAct();
  const [picked, setPicked] = useState<number | null>(null);
  const [sheet, setSheet] = useState<'start' | 'give' | null>(null);
  // The celebration's "next" was tapped: the start sheet follows once that modal has gone.
  const [startNext, setStartNext] = useState(false);
  // `onDismiss` opens it; this only guards a dismissal iOS never reports (as `Sheet` does).
  useEffect(() => {
    if (!startNext) return;
    const fallback = setTimeout(() => {
      setStartNext(false);
      setSheet('start');
    }, 600);
    return () => clearTimeout(fallback);
  }, [startNext]);
  const [finish, setFinish] = useState<number>(0);
  const [seen, setSeen] = useState<string[]>(loadSeen);
  const giveHeight = Math.round(useWindowDimensions().height * 0.5);
  const view = load.value;
  const isClass = group.kind === 'class';
  const open = view?.open ?? null;
  const cells = useMemo(() => (open ? khatmCells(open) : []), [open]);
  const cell = picked ? (cells[picked - 1] ?? null) : null;
  const celebrate = view ? khatmToCelebrate(view, seen, today) : null;

  const close = () => {
    setPicked(null);
    setSheet(null);
  };
  const markSeen = (id: string) => {
    const next = withSeen(seen, id);
    setSeen(next);
    saveSeen(next);
  };
  const run = (key: string, call: () => Promise<Result<string>>, said?: string) => {
    close();
    void act.run(key, call, { refuse: (status) => refused(status, group.kind), said, then: load.reload });
  };
  // One juz's native menu, only what applies (lib/social/khatm-board `juzActions`); a cell with none is not pressable.
  const openJuz = async (c: KhatmCell) => {
    if (!open || !view) return;
    const choice = await actionMenu(juzActions(c, view.staff), { title: `Juz ${c.juz}`, message: cellLine(c) });
    if (choice === 'claim') run('claim', () => ops.claimKhatmJuz(open.id, c.juz));
    else if (choice === 'done' || choice === 'undone') run('done', () => ops.setKhatmJuzDone(open.id, c.juz, choice === 'done'));
    else if (choice === 'release') {
      if (await confirm(ASK.handBack(c.juz))) run('release', () => ops.releaseKhatmJuz(open.id, c.juz));
    } else if (choice === 'reopen') {
      if (await confirm(ASK.reopen(c.juz, c.who ? nameOf(c.who) : null))) run('assign', () => ops.assignKhatmJuz(open.id, c.juz, null));
    } else if (choice === 'give') {
      // The member list can be long: it stays a sheet for now.
      setPicked(c.juz);
      setSheet('give');
    }
  };
  // The khatm's own menu, for its staff: both steps asked first.
  const more = async () => {
    if (!open) return;
    const choice = await actionMenu([{ key: 'share' as const, label: 'Share out the open juz' }, { key: 'end' as const, label: 'End this khatm', destructive: true }], { title: open.title ?? 'Khatm' });
    if (choice === 'share') {
      if (await confirm(ASK.shareOut)) run('share', () => ops.shareOutKhatm(open.id), 'Shared out.');
    } else if (choice === 'end') {
      if (await confirm(ASK.endKhatm)) run('end', () => ops.endGroupKhatm(open.id), 'Ended.');
    }
  };

  if (!load.ready || !view) return load.failure ? <Say notice={{ text: load.failure.message, tone: 'coral' }} /> : null;

  return (
    <>
      <Card style={styles.card}>
        <View style={styles.head}>
          <Glyph symbol="book.fill" tone={readHue} />
          <View style={styles.headText}>
            <Txt variant="label" style={styles.title} numberOfLines={1} accessibilityRole="header">
              {open ? (open.title ?? (isClass ? 'Class khatm' : 'Group khatm')) : 'Read it together'}
            </Txt>
            <Txt variant="caption" numberOfLines={1}>
              {open
                ? [`${khatmWords(open, today).count} read`, khatmWords(open, today).left ?? (open.finishBy ? `By ${dateWord(open.finishBy)}` : null)].filter(Boolean).join(' · ')
                : view.count
                  ? countWord(view.count)
                  : 'Share out the 30 juz'}
            </Txt>
          </View>
          {open && view.staff ? <IconButton symbol="ellipsis" label="Khatm options" onPress={() => void more()} /> : null}
        </View>

        <Say notice={act.notice} />

        {open ? (
          <>
            <View style={styles.bar}>
              <ProgressBar spoken value={khatmCount(open).share} tone={readHue} />
            </View>
            <View style={styles.grid}>
              {cells.map((c) => (
                <View key={c.juz} style={styles.cellWrap}>
                  <Cell cell={c} onPress={juzActions(c, view.staff).length ? () => void openJuz(c) : undefined} />
                </View>
              ))}
            </View>
            {mineWord(open) ? (
              <Txt variant="label" tone={readHue} style={styles.mine}>
                {mineWord(open)}
              </Txt>
            ) : null}
            <Txt variant="caption">Separate from your own khatm.</Txt>
          </>
        ) : view.staff ? (
          <Button kind="go" tone={readHue} label={view.count ? 'Start the next' : 'Start a khatm'} onPress={() => setSheet('start')} />
        ) : (
          <Txt variant="caption">{isClass ? 'A teacher can start one.' : 'An admin can start one.'}</Txt>
        )}
      </Card>

      <Sheet visible={sheet === 'give'} title={cell ? `Give Juz ${cell.juz} to` : ''} onClose={close}>
        {open && cell ? (
          // Every member, however many: the list scrolls inside the sheet.
          <ScrollView style={{ maxHeight: giveHeight }} contentContainerStyle={styles.give} showsVerticalScrollIndicator>
            {members
              .filter((m) => m.profile.id !== cell.who?.id)
              .map((m) => (
                <Choice key={m.profile.id} label={m.profile.id === screen.me?.id ? 'Me' : nameOf(m.profile)} onPress={() => run('assign', () => ops.assignKhatmJuz(open.id, cell.juz, m.profile.id))} />
              ))}
          </ScrollView>
        ) : null}
      </Sheet>

      <Sheet visible={sheet === 'start'} title="Start a khatm" message="Finish by" onClose={close}>
        <Chips options={FINISH} value={finish} onChange={setFinish} tone={readHue} />
        <Button
          kind="go"
          tone={readHue}
          label="Start"
          busy={act.busy === 'start'}
          onPress={() => {
            close();
            void act.run('start', () => ops.startGroupKhatm(group.id, { finish: finish ? shiftDay(today, finish) : null }), {
              refuse: (result) => (result.status === 'ok' ? null : result.status === 'limited' ? 'Too many today. Try tomorrow.' : refused(result.status, group.kind)),
              then: load.reload,
            });
          }}
        />
      </Sheet>

      {/* A modal of its own, outside the sheet gate: the start sheet is asked for only once iOS says it is gone. */}
      <Modal
        visible={!!celebrate && sheet === null && !startNext}
        animationType="fade"
        onDismiss={() => {
          if (!startNext) return;
          setStartNext(false);
          setSheet('start');
        }}
        onRequestClose={() => {
          if (celebrate) markSeen(celebrate);
        }}>
        {celebrate ? (
          <Moment
            name={group.name}
            isPublic={isPublic && group.kind === 'group'}
            count={view.count}
            mine={view.last?.mine ?? 0}
            canStart={view.staff && !open}
            onNext={() => {
              markSeen(celebrate);
              // iOS reports the dismissal (`onDismiss`); elsewhere there is nothing to wait for.
              if (Platform.OS === 'ios') setStartNext(true);
              else setSheet('start');
            }}
            onDone={() => markSeen(celebrate)}
          />
        ) : null}
      </Modal>
    </>
  );
}

/** One juz on the board: read is solid violet with a check; taken shows who; the viewer's own is ringed; open is plain. */
function Cell({ cell, onPress }: { cell: KhatmCell; onPress?: () => void }) {
  const tone = hue[readHue];
  const edge = useLines();
  const read = cell.state === 'read';
  return (
    <Lipped
      accessibilityRole={onPress ? 'button' : undefined}
      accessibilityLabel={cellWord(cell)}
      onPress={
        onPress
          ? () => {
              feel.select();
              onPress();
            }
          : undefined
      }
      face={read ? tone.solid : cell.state === 'taken' ? tone.wash : color.surface}
      edge={read ? tone.deep : cell.mine ? tone.base : color.tileLip}
      depth={3}
      round={14}
      faceStyle={[styles.cell, { borderColor: cell.mine ? edge.hue[readHue].base : read ? edge.hue[readHue].solid : cell.state === 'taken' ? edge.hue[readHue].wash : edge.surface }]}>
      {cell.state === 'taken' && cell.who ? <Avatar avatar={cell.who.avatar} of={cell.who} size={22} /> : null}
      {cell.state === 'taken' && !cell.who ? <SymbolView accessible={false} name="person.fill" size={14} tintColor={tone.text} /> : null}
      {read ? <SymbolView accessible={false} name="checkmark" size={12} weight="bold" tintColor={tone.ink} /> : null}
      <Txt variant="label" style={[styles.number, read ? { color: tone.ink } : cell.state === 'taken' ? { color: tone.text } : null, cell.state !== 'open' && styles.numberSmall]}>
        {cell.juz}
      </Txt>
    </Lipped>
  );
}

/** All 30 read: the khatm moment, for the group. Shown once to each member on this phone. */
function Moment({ name, isPublic, count, mine, canStart, onNext, onDone }: { name: string; isPublic: boolean; count: number; mine: number; canStart: boolean; onNext: () => void; onDone: () => void }) {
  const tone = hue[readHue];
  useEffect(() => {
    feel.khatm();
  }, []);
  return (
    <SafeAreaView style={styles.moment}>
      <Confetti />
      <ShareCorner
        art={(size) => <Art name="khatmComplete" size={size} />}
        line={shareLine({ kind: 'groupKhatm', name, public: isPublic })}
        message={shareMessage({ kind: 'groupKhatm', name, public: isPublic })}
      />
      <View style={styles.momentBody}>
        <Rise>
          <View style={styles.art}>
            <View style={styles.glow}>
              <Glow size={330} color={tone.wash} strength={0.9} />
            </View>
            <Art name="khatmComplete" size={260} />
          </View>
        </Rise>
        <Rise delay={140}>
          <Txt variant="display" center accessibilityRole="header" style={styles.momentTitle}>
            Khatm complete
          </Txt>
        </Rise>
        <Rise delay={200}>
          <Txt variant="body" tone="muted" center>
            {name}’s {ordinal(Math.max(1, count))}, read together.
            {mine ? ` You read ${mine} juz.` : ''}
          </Txt>
        </Rise>
      </View>
      <View style={styles.momentFoot}>
        {canStart ? <Button kind="go" tone={readHue} label="Start the next" onPress={onNext} /> : null}
        <Button kind={canStart ? 'text' : 'go'} tone={readHue} label={canStart ? 'Not now' : 'Done'} onPress={onDone} />
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  card: { gap: space.m },
  give: { gap: space.s, paddingBottom: space.xs },
  head: { flexDirection: 'row', alignItems: 'center', gap: space.m },
  headText: { flex: 1, gap: 2 },
  title: { fontFamily: face.bold, fontSize: 17 },
  bar: { flexDirection: 'row' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -3, rowGap: space.s },
  cellWrap: { width: `${100 / 6}%`, paddingHorizontal: 3 },
  cell: { height: 50, alignItems: 'center', justifyContent: 'center', borderWidth: outline },
  number: { fontFamily: face.bold, fontSize: 16 },
  numberSmall: { fontSize: 11, lineHeight: 13 },
  mine: { fontFamily: face.bold },
  moment: { flex: 1, backgroundColor: color.canvas },
  momentBody: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: margin.screen, gap: space.m },
  art: { width: 300, height: 300, alignItems: 'center', justifyContent: 'center' },
  glow: { position: 'absolute', top: -15, left: -15 },
  momentTitle: { fontSize: 34, lineHeight: 40 },
  momentFoot: { paddingHorizontal: margin.screen, paddingBottom: space.m, paddingTop: space.s, gap: space.s },
});
