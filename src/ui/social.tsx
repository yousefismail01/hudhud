/**
 * The parts the friends, groups and classes screens are built from: the page
 * with its states (loading, offline, failed, empty), rows of people, the
 * small controls. Everything is tokens; nothing here knows a colour.
 */
import { SymbolView, type SFSymbol } from 'expo-symbols';
import { Children, type ReactNode, useRef, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  RefreshControl,
  ScrollView,
  Share,
  StyleSheet,
  type TextInputProps,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import type { Failure } from '@/lib/social/api';
import type { Card as Person } from '@/lib/social/decode';
import type { StudentStatus } from '@/lib/social/glance';
import { stackOf } from '@/lib/social/places';
import { ASK } from '@/lib/social/words';
import { Avatar } from '@/ui/avatar';
import { confirm } from '@/ui/confirm';
import { Button, feel, Lipped, NavBar } from '@/ui/core';
import { SegmentedControl } from '@/ui/controls';
import { OutlinedField } from '@/ui/fields';
import { SwitchRow as SharedSwitchRow } from '@/ui/rows';
import { EmptyState, ErrorState, Notice as NoticeLine, Skeleton } from '@/ui/states';
import type { Load, Notice } from '@/ui/social-hooks';
import { color, control, hue, icon, type HueName, margin, outline, radius, space, useLines, usePalette } from '@/ui/tokens';
import { face, Txt } from '@/ui/type';

// ---------------------------------------------------------------- the page

type PageProps = {
  title?: string;
  onBack: () => void;
  close?: boolean;
  right?: ReactNode;
  /** Pull to refresh, when the page reads something. */
  load?: Pick<Load<unknown>, 'refreshing' | 'refresh'>;
  /** Pinned under the scrolling content: the page's one main action. */
  footer?: ReactNode;
  /** Called when the content's end comes within a screen of view (paged lists load more); the caller guards against a second call while one is loading. */
  onNearEnd?: () => void;
  children: ReactNode;
};

/** A pushed screen: nav bar, scrolling content that keeps clear of the keyboard, pull to refresh. */
export function Page({ title, onBack, close, right, load, footer, onNearEnd, children }: PageProps) {
  const palette = usePalette();
  // The viewport's height, and whether the end is in reach: a list shorter than the screen counts as reached.
  const view = useRef(0);
  const offset = useRef(0);
  const near = (height: number) => {
    if (onNearEnd && view.current && offset.current + view.current >= height - view.current) onNearEnd();
  };
  return (
    <SafeAreaView style={styles.screen} edges={footer ? ['top', 'bottom'] : ['top']}>
      <NavBar title={title} onBack={onBack} close={close} right={right} />
      <KeyboardAvoidingView style={styles.fill} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          scrollEventThrottle={onNearEnd ? 100 : undefined}
          onLayout={onNearEnd ? (e) => (view.current = e.nativeEvent.layout.height) : undefined}
          onScroll={
            onNearEnd
              ? (e) => {
                  offset.current = e.nativeEvent.contentOffset.y;
                  near(e.nativeEvent.contentSize.height);
                }
              : undefined
          }
          onContentSizeChange={onNearEnd ? (_w, h) => near(h) : undefined}
          refreshControl={load ? <RefreshControl refreshing={load.refreshing} onRefresh={load.refresh} tintColor={palette.color.muted} /> : undefined}>
          {children}
        </ScrollView>
        {footer ? <View style={styles.footer}>{footer}</View> : null}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

/** While the first read is under way. */
export function Loading() {
  return (
    <View style={styles.loading}>
      <Skeleton blocks={[64, 64, 64]} />
    </View>
  );
}

/** A read that failed with nothing to show: says which kind, and offers to try again (ui/states `ErrorState`). */
export function Problem({ failure, onRetry }: { failure: Failure; onRetry: () => unknown }) {
  return <ErrorState offline={failure.offline} message={failure.message} onRetry={onRetry} />;
}

/** Nothing here yet: a title, one line, and the way to change that (ui/states `EmptyState`). */
export function Empty({ symbol, title, line, action }: { symbol: SFSymbol; title: string; line?: string; action?: ReactNode }) {
  return <EmptyState symbol={symbol} title={title} line={line} action={action} />;
}

/**
 * A read's states in one place: loading, failed with nothing to show, or the
 * content. A refresh that fails keeps what was shown and says so above it.
 */
export function Loaded<T>({ load, children }: { load: Load<T>; children: (value: T) => ReactNode }) {
  if (!load.ready) {
    if (load.failure) return <Problem failure={load.failure} onRetry={load.refresh} />;
    return <Loading />;
  }
  return (
    <>
      {load.failure ? <NoticeLine text={load.failure.offline ? 'No connection. Showing the last update.' : load.failure.message} /> : null}
      {children(load.value as T)}
    </>
  );
}

/** One line about what just happened, near the action: coral when it did not go through; spoken as it appears (ui/states `Notice`). */
export function Say({ notice }: { notice: Notice | null }) {
  return <NoticeLine text={notice?.text ?? null} tone={notice?.tone} quiet />;
}

// ---------------------------------------------------------------- lists

/** A titled list in one outlined card, rows divided by thin rules. */
export function Group({ title, action, children }: { title?: string; action?: ReactNode; children: ReactNode }) {
  const lines = useLines();
  const rows = Children.toArray(children);
  if (rows.length === 0) return null;
  return (
    <View style={styles.group}>
      {title || action ? (
        <View style={styles.groupHead}>
          <Txt variant="micro" tone="muted" style={styles.groupTitle} accessibilityRole="header">
            {title}
          </Txt>
          {action}
        </View>
      ) : null}
      <View style={[[styles.list, { borderColor: lines.hairline }], { borderColor: lines.hairline }]}>
        {rows.map((row, i) => (
          <View key={i} style={i > 0 && [styles.rowLine, { borderTopColor: lines.rule }]}>
            {row}
          </View>
        ))}
      </View>
    </View>
  );
}

/**
 * One row of a virtualized list drawn as ui/social `Group` draws its rows: one outlined surface, rounded at the
 * first and last row, thin rules between. For FlatList / SectionList cells, where `Group` cannot wrap them.
 */
export function GroupCell({ index, count, children }: { index: number; count: number; children: ReactNode }) {
  const lines = useLines();
  return (
    <View
      style={[
        styles.cell,
        { borderColor: lines.hairline },
        index === 0 && styles.cellFirst,
        index === count - 1 && styles.cellLast,
        index > 0 && { borderTopColor: lines.rule, borderTopWidth: 1 },
      ]}>
      {children}
    </View>
  );
}

type RowProps = {
  /** What stands at the left: an avatar, a mark, a symbol. */
  lead?: ReactNode;
  title: string;
  sub?: string;
  /** Lines the title may take (1 unless said): 2 where cutting a name would lose it (a board, a directory). */
  titleLines?: number;
  /** How many lines the sub line may take before it is cut (2 unless said). */
  subLines?: number;
  /** A second small line in a colour: a status. */
  note?: { text: string; tone: HueName };
  /** At the right, before the chevron. */
  detail?: string;
  right?: ReactNode;
  onPress?: () => void;
  /** The viewer's own row on a board. */
  you?: boolean;
  accessibilityLabel?: string;
  /** The press opens a menu of actions (delete, undo) rather than a screen: a trailing ⋯, never a chevron. */
  menu?: boolean;
};

/** A row: pressable (with a chevron, or ⋯ when it opens a menu) when it leads somewhere, plain when it does not. */
export function Row({ lead, title, titleLines = 1, sub, subLines = 2, note, detail, right, onPress, you, accessibilityLabel, menu }: RowProps) {
  // A flat row has no lip to press into: its face darkens under the finger instead.
  const [pressed, setPressed] = useState(false);
  const body = (
    <>
      {lead}
      <View style={styles.rowText}>
        <Txt variant="label" numberOfLines={titleLines} style={styles.rowTitle}>
          {title}
        </Txt>
        {sub ? (
          <Txt variant="caption" numberOfLines={subLines}>
            {sub}
          </Txt>
        ) : null}
        {note ? (
          <Txt variant="caption" tone={note.tone} numberOfLines={1} style={styles.noteText}>
            {note.text}
          </Txt>
        ) : null}
      </View>
      {detail ? (
        <Txt variant="caption" numberOfLines={1} style={styles.detail}>
          {detail}
        </Txt>
      ) : null}
      {right}
      {onPress ? <SymbolView accessible={false} name={menu ? 'ellipsis' : 'chevron.right'} size={icon.xs} weight="semibold" tintColor={menu ? color.muted : color.faint} /> : null}
    </>
  );
  const label = accessibilityLabel ?? [title, sub, note?.text, detail].filter(Boolean).join(', ');
  if (!onPress) {
    return (
      <View accessible={!right} accessibilityLabel={right ? undefined : label} style={[styles.row, you && styles.rowYou]}>
        {body}
      </View>
    );
  }
  return (
    <Lipped
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={() => {
        feel.select();
        onPress();
      }}
      accessibilityHint={menu ? 'Shows actions' : undefined}
      onPressIn={() => setPressed(true)}
      onPressOut={() => setPressed(false)}
      face={pressed ? color.surface : you ? color.you : color.raised}
      edge={you ? color.you : color.raised}
      depth={0}
      round={0}
      faceStyle={styles.row}>
      {body}
    </Lipped>
  );
}

/** A person as a row: avatar, name, handle or what they share. */
export function PersonRow({ person, sub, size = 44, ...rest }: Omit<RowProps, 'title' | 'lead'> & { person: Person; size?: number }) {
  return <Row lead={<Avatar avatar={person.avatar} of={person} size={size} />} title={nameOf(person)} sub={sub ?? `@${person.handle}`} {...rest} />;
}

export const nameOf = (person: Person) => person.displayName || `@${person.handle}`;

/** A row's symbol in a soft square of its colour. */
export function Glyph({ symbol, tone = 'blue', size = 36 }: { symbol: SFSymbol; tone?: HueName; size?: number }) {
  return (
    <View style={[styles.glyph, { width: size, height: size, borderRadius: size * 0.3, backgroundColor: hue[tone].wash }]}>
      <SymbolView accessible={false} name={symbol} size={Math.round(size * 0.5)} weight="semibold" tintColor={hue[tone].text} />
    </View>
  );
}

/** A rank on a board: gold, silver and bronze for the first three. */
export function Rank({ n }: { n: number | null }) {
  const medal = n === 1 ? color.rankGold : n === 2 ? color.rankSilver : n === 3 ? color.rankBronze : null;
  return (
    <View style={[styles.rank, medal ? { backgroundColor: medal } : null]}>
      <Txt variant="label" style={[styles.rankText, medal ? { color: color.onArt } : null]}>
        {n ?? '–'}
      </Txt>
    </View>
  );
}

/** A student's standing, in colour: coral asks for the teacher, sand is quiet, blue is still to come, violet is on lighter days. */
export const STATUS_TONE: Record<StudentStatus, HueName> = { on_track: 'emerald', slipped: 'coral', absent: 'sand', waiting: 'blue', paused: 'violet' };

/** A small word in a pill of its colour: a status at a glance. */
export function Tag({ label, tone }: { label: string; tone: HueName }) {
  return (
    <View style={[styles.tag, { backgroundColor: hue[tone].wash }]}>
      <Txt variant="caption" tone={tone} style={styles.tagText}>
        {label}
      </Txt>
    </View>
  );
}

// ---------------------------------------------------------------- controls

/** A switch with its label and an optional line: the shared rows `SwitchRow`, kept under this name for social screens. */
export const SwitchRow = SharedSwitchRow;

/** Two or three views of one screen: the shared `SegmentedControl` (tabs to VoiceOver), kept under this name. */
export function Segments<K extends string>({ options, value, onChange, label }: { options: readonly { key: K; label: string }[]; value: K; onChange: (key: K) => void; label?: string }) {
  return <SegmentedControl options={options.map((o) => ({ value: o.key, label: o.label }))} value={value} onChange={onChange} accessibilityLabel={label} />;
}

/** One of a few short answers (or, with `chosen`, several), as chips in a wrapping row. */
export function Chips<K extends string | number>({
  options,
  value,
  chosen,
  onChange,
  tone = 'emerald',
}: {
  options: readonly { key: K; label: string }[];
  value: K | null;
  /** Several at once: every key in it is on, and `value` is not read. */
  chosen?: readonly K[];
  onChange: (key: K) => void;
  tone?: HueName;
}) {
  return (
    <View style={styles.chips}>
      {options.map((option) => {
        const on = chosen ? chosen.includes(option.key) : option.key === value;
        return (
          <Lipped
            key={String(option.key)}
            accessibilityRole="button"
            accessibilityLabel={option.label}
            accessibilityState={{ selected: on }}
            onPress={() => {
              feel.select();
              onChange(option.key);
            }}
            face={on ? hue[tone].wash : color.raised}
            edge={on ? hue[tone].base : color.hairline}
            depth={2}
            round={radius.full}
            faceStyle={[styles.chip, { borderColor: on ? hue[tone].base : color.hairline }]}>
            <Txt variant="label" tone={on ? tone : 'text'} style={styles.chipText}>
              {option.label}
            </Txt>
          </Lipped>
        );
      })}
    </View>
  );
}

/** An outlined text field with its label above; focused, the outline turns dark. */
export function Field(props: TextInputProps & { label: string; hint?: string }) {
  return <OutlinedField {...props} />;
}

/** A heading over a part of a form. */
export function Heading({ title, line }: { title: string; line?: string }) {
  return (
    <View style={styles.heading}>
      <Txt variant="title" accessibilityRole="header">
        {title}
      </Txt>
      {line ? (
        <Txt variant="body" tone="muted">
          {line}
        </Txt>
      ) : null}
    </View>
  );
}

// ---------------------------------------------------------------- people and groups

/** Up to three small avatars overlapping, then a count: who is at a place. */
export function AvatarStack({ people, size = 24, label }: { people: Person[]; size?: number; label?: string }) {
  const lines = useLines();
  if (people.length === 0) return null;
  const { shown, more } = stackOf(people);
  return (
    <View style={styles.stack} accessible={!!label} accessibilityRole={label ? 'image' : undefined} accessibilityLabel={label}>
      {shown.map((person, i) => (
        <View key={person.id} style={[styles.stackItem, { width: size + 4, height: size + 4, borderRadius: (size + 4) / 2, marginLeft: i === 0 ? 0 : -size * 0.3 }]}>
          <Avatar avatar={person.avatar} of={person} size={size} />
        </View>
      ))}
      {more > 0 ? (
        <View style={[styles.stackMore, { borderColor: lines.raised,  height: size + 4, minWidth: size + 4, borderRadius: (size + 4) / 2, marginLeft: -size * 0.3 }]}>
          <Txt variant="caption" tone="text" style={styles.stackMoreText}>
            +{more}
          </Txt>
        </View>
      ) : null}
    </View>
  );
}

/** A group's look: the saved numbers (`groups.emblem`, `groups.colour`) to a symbol and a hue. Append, never reorder. */
export const GROUP_SYMBOLS: readonly SFSymbol[] = [
  'book.closed.fill',
  'graduationcap.fill',
  'moon.stars.fill',
  'sunrise.fill',
  'star.fill',
  'leaf.fill',
  'flame.fill',
  'mountain.2.fill',
  'drop.fill',
  'sparkles',
  'heart.fill',
  'house.fill',
];
export const GROUP_HUES: readonly HueName[] = ['emerald', 'gold', 'blue', 'coral', 'sand', 'violet'];
export const groupHue = (colour: number): HueName => GROUP_HUES[colour % GROUP_HUES.length] ?? 'emerald';

/** A group or class's mark: its symbol on a rounded square of its colour. Decorative. */
export function GroupMark({ emblem, colour, size = 44 }: { emblem: number; colour: number; size?: number }) {
  const tone = groupHue(colour);
  return (
    <View style={[styles.mark, { width: size, height: size, borderRadius: size * 0.32, backgroundColor: hue[tone].solid, borderBottomColor: hue[tone].deep }]}>
      <SymbolView accessible={false} name={GROUP_SYMBOLS[emblem % GROUP_SYMBOLS.length] ?? GROUP_SYMBOLS[0]} size={Math.round(size * 0.48)} weight="semibold" tintColor={hue[tone].ink} />
    </View>
  );
}

/** A code to pass on: large and selectable, with Share (the share sheet has Copy). `message` is what goes out: the invite link, with the code after it for typing (lib/social/invite). `code` null is still loading; '' could not be read. */
export function CodeCard({ title, code, message, hint, busy, onNew }: { title: string; code: string | null; message: (code: string) => string; hint?: string; busy?: boolean; onNew?: () => void }) {
  const lines = useLines();
  return (
    <View style={[styles.code, { borderColor: lines.hairline }]}>
      <Txt variant="micro" tone="muted">
        {title}
      </Txt>
      {code ? (
        <Txt variant="title" selectable style={styles.codeText} accessibilityLabel={`${title}: ${code.split('').join(' ')}`}>
          {code}
        </Txt>
      ) : code === '' ? (
        <Txt variant="title" tone="faint" style={styles.codeText} accessibilityLabel="Not available">
          ––––
        </Txt>
      ) : (
        <ActivityIndicator color={color.muted} style={styles.codeWait} />
      )}
      {hint ? (
        <Txt variant="caption" center>
          {hint}
        </Txt>
      ) : null}
      <View style={styles.codeActions}>
        <Button
          kind="outline"
          small
          symbol="square.and.arrow.up"
          label="Share"
          disabled={!code}
          onPress={() => {
            if (code) Share.share({ message: message(code) }).catch(() => {});
          }}
          style={styles.fill}
        />
        {/* The old code stops working: asked first. */}
        {onNew ? <Button kind="outline" small label="New code" busy={busy} disabled={!code} onPress={() => void confirm(ASK.newCode).then((yes) => yes && onNew())} style={styles.fill} /> : null}
      </View>
    </View>
  );
}

/** Three figures side by side: a person's totals. */
export function Figures({ items }: { items: { value: string; label: string }[] }) {
  return (
    <View style={styles.figures}>
      {items.map((item) => (
        <View key={item.label} style={styles.figure} accessible accessibilityLabel={`${item.value} ${item.label}`}>
          <Txt variant="title" style={styles.figureValue}>
            {item.value}
          </Txt>
          <Txt variant="caption" center style={styles.figureLabel}>
            {item.label}
          </Txt>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.canvas },
  fill: { flex: 1 },
  content: { paddingHorizontal: margin.screen, paddingTop: space.s, paddingBottom: space.xxxl, gap: space.xl },
  footer: { paddingHorizontal: margin.screen, paddingTop: space.s, paddingBottom: space.s, gap: space.s, backgroundColor: color.canvas },
  loading: { paddingVertical: space.l, paddingHorizontal: margin.screen },
  state: { alignItems: 'center', gap: space.s, paddingVertical: space.xxxl, paddingHorizontal: space.xl },
  group: { gap: space.s },
  groupHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 20 },
  groupTitle: { marginLeft: space.xs },
  list: { borderRadius: radius.card, borderWidth: outline, overflow: 'hidden', backgroundColor: color.raised },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.m, minHeight: 64, paddingHorizontal: space.l, paddingVertical: space.s },
  rowYou: { backgroundColor: color.you },
  cell: { overflow: 'hidden', borderLeftWidth: outline, borderRightWidth: outline, backgroundColor: color.raised },
  cellFirst: { borderTopWidth: outline, borderTopLeftRadius: radius.card, borderTopRightRadius: radius.card },
  cellLast: { borderBottomWidth: outline, borderBottomLeftRadius: radius.card, borderBottomRightRadius: radius.card },
  rowLine: { borderTopWidth: 1 },
  rowText: { flex: 1, gap: 2 },
  rowTitle: { fontSize: 17, fontFamily: face.bold },
  noteText: { fontFamily: face.semibold },
  detail: { fontFamily: face.semibold, maxWidth: 130 },
  glyph: { alignItems: 'center', justifyContent: 'center' },
  rank: { width: 30, height: 30, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  rankText: { fontFamily: face.bold },
  tag: { borderRadius: radius.full, paddingHorizontal: space.m, paddingVertical: 3 },
  tagText: { fontFamily: face.bold, fontSize: 13, lineHeight: 17 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.s },
  chip: { minHeight: control.minTouch, paddingHorizontal: space.l, justifyContent: 'center', borderWidth: outline },
  chipText: { fontFamily: face.bold, fontSize: 15 },
  heading: { gap: space.xs },
  stack: { flexDirection: 'row', alignItems: 'center' },
  stackItem: { alignItems: 'center', justifyContent: 'center', backgroundColor: color.raised },
  stackMore: { alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6, backgroundColor: color.surface, borderWidth: outline },
  stackMoreText: { fontFamily: face.bold, fontSize: 12, lineHeight: 15 },
  mark: { alignItems: 'center', justifyContent: 'center', borderBottomWidth: 3 },
  code: {
    alignItems: 'center',
    gap: space.s,
    padding: space.l,
    borderRadius: radius.card,
    borderWidth: outline,
    borderBottomWidth: outline + 2,
    backgroundColor: color.raised,
  },
  codeText: { fontSize: 28, lineHeight: 36, letterSpacing: 4 },
  codeWait: { height: 36 },
  codeActions: { flexDirection: 'row', gap: space.s, alignSelf: 'stretch', marginTop: space.xs },
  figures: { flexDirection: 'row', gap: space.s },
  figure: { flex: 1, alignItems: 'center', gap: 2, paddingVertical: space.m, borderRadius: radius.tile, backgroundColor: color.surface },
  figureValue: { fontSize: 22 },
  figureLabel: { fontSize: 12 },
});
