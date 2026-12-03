/**
 * A leaderboard's parts, shared by the Community tab's preview and the full board (`/leaderboard`): the figure
 * picker, one row, and the podium. Rows are the same height everywhere; the figure is the row's loudest text; the
 * viewer's row is tinted, never otherwise set apart. Everything is tokens.
 */
import { View, Pressable, StyleSheet } from 'react-native';

import type { BoardRow } from '@/lib/social/board';
import { BOARD_HINT } from '@/lib/social/board';
import type { Board } from '@/lib/social/types';
import { Avatar } from '@/ui/avatar';
import { feel } from '@/ui/core';
import { nameOf, Rank, Row } from '@/ui/social';
import { color, control, hue, icon, opacity, radius, space } from '@/ui/tokens';
import { face, Txt } from '@/ui/type';

/** The board's figures, short enough to sit four in a row on a 375-pt phone. Only boards the server keeps. */
export const BOARD_CHOICES: readonly { key: Board; label: string }[] = [
  { key: 'noor_week', label: 'Noor' },
  { key: 'streak', label: 'Streak' },
  { key: 'sections_month', label: 'Sections' },
  { key: 'days_week', label: 'Days' },
];

/** Which figure the board ranks by: four small pills in one row, the chosen one in the brand's wash. Buttons with `selected`. */
export function BoardPicker({ value, onChange }: { value: Board; onChange: (b: Board) => void }) {
  return (
    <View style={styles.picker} accessibilityLabel="Rank by">
      {BOARD_CHOICES.map((m) => {
        const on = m.key === value;
        return (
          <Pressable
            key={m.key}
            accessibilityRole="button"
            accessibilityLabel={m.label}
            accessibilityHint={BOARD_HINT[m.key]}
            accessibilityState={{ selected: on }}
            hitSlop={{ top: space.xs, bottom: space.xs }}
            onPress={() => {
              if (on) return;
              feel.select();
              onChange(m.key);
            }}
            style={({ pressed }) => [styles.pill, { backgroundColor: on ? hue.emerald.wash : color.surface }, pressed && { opacity: opacity.pressedFace }]}>
            <Txt variant="label" tone={on ? 'emerald' : 'muted'} center numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>
              {m.label}
            </Txt>
          </Pressable>
        );
      })}
    </View>
  );
}

const ordinal = (n: number) => `${n}${n % 10 === 1 && n % 100 !== 11 ? 'st' : n % 10 === 2 && n % 100 !== 12 ? 'nd' : n % 10 === 3 && n % 100 !== 13 ? 'rd' : 'th'}`;

/** What VoiceOver hears for a place on a board: "2nd, Maryam, 420 Noor". */
export const placeLabel = (row: BoardRow, sub?: string | null) =>
  [row.rank ? ordinal(row.rank) : null, row.you ? 'You' : nameOf(row.profile), row.text, sub].filter(Boolean).join(', ');

/** One place on a board: rank, avatar, name and a line, the figure at the right. */
export function BoardEntry({ row, sub, onPress }: { row: BoardRow; sub?: string | null; onPress?: () => void }) {
  return (
    <Row
      you={row.you}
      lead={
        <View style={styles.lead}>
          <Rank n={row.rank} />
          <Avatar avatar={row.profile.avatar} of={row.profile} size={40} />
        </View>
      }
      title={row.you ? 'You' : nameOf(row.profile)}
      sub={sub ?? `@${row.profile.handle}`}
      titleLines={2}
      subLines={1}
      right={
        <>
          <Txt variant="label" style={[styles.figure, styles.tabular]} numberOfLines={1} maxFontSizeMultiplier={1.3}>
            {row.text}
          </Txt>
          {/* Your row opens nothing, so it has no chevron: keep its place so every figure ends on one line. */}
          {row.you || !onPress ? <View style={styles.chevronRoom} /> : null}
        </>
      }
      onPress={row.you ? undefined : onPress}
      accessibilityLabel={placeLabel(row, sub)}
    />
  );
}

/** The first three places side by side, first in the middle and largest. Only drawn when there are enough people (lib/social/hub `podiumOf`). */
export function Podium({ rows, onPress }: { rows: BoardRow[]; onPress: (row: BoardRow) => void }) {
  if (rows.length < 3) return null;
  // Second, first, third: the familiar shape. VoiceOver reads them in that order, each saying its place.
  const order = [rows[1], rows[0], rows[2]];
  return (
    <View style={styles.podium}>
      {order.map((row) => {
        const first = row === rows[0];
        const size = first ? 72 : 56;
        const body = (
          <>
            <Avatar avatar={row.profile.avatar} of={row.profile} size={size} />
            <Rank n={row.rank} />
            <Txt variant="label" center numberOfLines={1} style={styles.podiumName}>
              {row.you ? 'You' : nameOf(row.profile)}
            </Txt>
            <Txt variant="caption" tone="text" center numberOfLines={1} style={styles.figure}>
              {row.text}
            </Txt>
          </>
        );
        return row.you ? (
          <View key={row.profile.id} style={[styles.place, first && styles.placeFirst, styles.placeYou]} accessible accessibilityLabel={placeLabel(row)}>
            {body}
          </View>
        ) : (
          <Pressable
            key={row.profile.id}
            accessibilityRole="button"
            accessibilityLabel={placeLabel(row)}
            onPress={() => {
              feel.select();
              onPress(row);
            }}
            style={({ pressed }) => [styles.place, first && styles.placeFirst, pressed && { backgroundColor: color.surface }]}>
            {body}
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  picker: { flexDirection: 'row', gap: space.s },
  pill: { flex: 1, minHeight: control.minTouch - space.s, borderRadius: radius.full, alignItems: 'center', justifyContent: 'center', paddingHorizontal: space.xs },
  lead: { flexDirection: 'row', alignItems: 'center', gap: space.s },
  figure: { fontFamily: face.bold },
  tabular: { fontVariant: ['tabular-nums'] },
  chevronRoom: { width: icon.xs },
  podium: { flexDirection: 'row', alignItems: 'flex-end', gap: space.s },
  place: { flex: 1, alignItems: 'center', gap: space.xs, paddingVertical: space.m, paddingHorizontal: space.xs, borderRadius: radius.tile, minHeight: control.minTouch },
  placeFirst: { paddingBottom: space.xl },
  placeYou: { backgroundColor: color.you },
  podiumName: { alignSelf: 'stretch' },
});
