/**
 * (The week's labels scale to 1.2× only: they sit in a grid of fixed dots, and each cell is read out in full.)
 * An accountability partner as drawn: the shared week (two rows of seven days, you above, them below) and the card
 * the Community tab shows. A day recited is a filled dot with a check; a day not recited an empty ring; a private
 * partner's row says "Private" once instead of seven rings. Never colour alone: each cell is read out in words.
 */
import { SymbolView } from 'expo-symbols';
import { StyleSheet, View } from 'react-native';

import { cheerLine, type Partner, sharedWeek, standingOf, standingWord, togetherLine, type WeekCell } from '@/lib/social/partners';
import { Avatar } from '@/ui/avatar';
import { PressCard } from '@/ui/core';
import { nameOf } from '@/ui/social';
import { hue, radius, space, stroke, useLines } from '@/ui/tokens';
import { face, Txt } from '@/ui/type';

const DOT = 22;

function Dot({ on, today }: { on: boolean; today: boolean }) {
  const lines = useLines();
  return (
    <View
      style={[
        styles.dot,
        on ? { backgroundColor: hue.emerald.solid } : { borderWidth: stroke.chosen, borderColor: today ? lines.hue.emerald.base : lines.hairline },
      ]}>
      {on ? <SymbolView accessible={false} name="checkmark" size={11} weight="heavy" tintColor={hue.emerald.ink} /> : null}
    </View>
  );
}

const cellLabel = (cell: WeekCell, them: string) =>
  `${cell.today ? 'Today' : cell.name}: ${cell.me ? 'you recited' : 'you didn’t recite'}${cell.them === null ? '' : `, ${them} ${cell.them ? 'recited' : 'didn’t'}`}`;

/** The seven days ending today, you on the first row and your partner on the second. */
export function PartnerWeek({ partner, today }: { partner: Partner; today: string }) {
  const cells = sharedWeek(partner, today);
  const them = nameOf(partner.profile);
  return (
    <View style={styles.week}>
      <View style={styles.weekNames} accessible={false}>
        <View style={styles.weekName} />
        <Txt variant="caption" numberOfLines={1} maxFontSizeMultiplier={1.2} style={styles.weekName}>
          You
        </Txt>
        <Txt variant="caption" numberOfLines={1} maxFontSizeMultiplier={1.2} style={styles.weekName}>
          {them}
        </Txt>
      </View>
      <View style={styles.weekDays}>
        {cells.map((cell) => (
          <View key={cell.day} style={styles.col} accessible accessibilityLabel={cellLabel(cell, them)}>
            <Txt variant="caption" tone={cell.today ? 'text' : 'muted'} center maxFontSizeMultiplier={1.2} style={[styles.weekName, cell.today && styles.todayLetter]}>
              {cell.letter}
            </Txt>
            <Dot on={cell.me} today={cell.today} />
            {cell.them === null ? <View style={styles.dotRoom} /> : <Dot on={cell.them} today={cell.today} />}
          </View>
        ))}
        {partner.theirWeek === null ? (
          <View style={styles.privateRow} pointerEvents="none">
            <Txt variant="caption" center>
              Keeps their days private
            </Txt>
          </View>
        ) : null}
      </View>
    </View>
  );
}

/** A partner on the Community tab: both of you, the week, and one line that celebrates or carries their word. */
export function PartnerCard({ partner, me, today, onPress }: { partner: Partner; me: { avatar: number; displayName: string; handle: string; id: string } | null; today: string; onPress: () => void }) {
  const lines = useLines();
  const them = nameOf(partner.profile);
  const mine = standingWord(standingOf(partner.myWeek, partner.myAim));
  const theirs = standingWord(standingOf(partner.theirWeek, partner.theirAim));
  const celebrate = togetherLine(partner, today);
  const word = cheerLine(partner.fromThem, today);
  const summary = [mine ? `You ${mine}` : null, theirs ? `${them} ${theirs}` : null].filter(Boolean).join(' · ');
  return (
    <PressCard onPress={onPress} hint="Opens your partnership" label={[`Partner: ${them}`, summary, celebrate, word ? `${them} sent: ${word}` : null].filter(Boolean).join('. ')} faceStyle={styles.card}>
      <View style={styles.cardHead}>
        <View style={styles.pair}>
          {me ? <Avatar avatar={me.avatar} of={me} size={36} /> : null}
          <View style={[styles.pairSecond, { borderColor: lines.raised }]}>
            <Avatar avatar={partner.profile.avatar} of={partner.profile} size={36} />
          </View>
        </View>
        <View style={styles.flex}>
          <Txt variant="card" numberOfLines={1}>
            You & {them}
          </Txt>
          {summary ? (
            <Txt variant="caption" numberOfLines={2}>
              {summary}
            </Txt>
          ) : null}
        </View>
      </View>
      <PartnerWeek partner={partner} today={today} />
      {celebrate ? (
        <Txt variant="caption" tone="emerald" style={styles.bold}>
          {celebrate}
        </Txt>
      ) : null}
      {word ? (
        <Txt variant="caption" tone="text" numberOfLines={1}>
          <Txt variant="caption" style={styles.bold}>
            {them}:
          </Txt>{' '}
          {word}
        </Txt>
      ) : null}
    </PressCard>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, gap: space.xxs },
  bold: { fontFamily: face.bold },
  card: { gap: space.m },
  cardHead: { flexDirection: 'row', alignItems: 'center', gap: space.m },
  pair: { flexDirection: 'row' },
  pairSecond: { marginLeft: -space.m, borderWidth: stroke.strong, borderRadius: radius.full },
  week: { flexDirection: 'row', gap: space.s },
  weekNames: { gap: space.xs, width: 64 },
  weekName: { height: DOT, lineHeight: DOT },
  weekDays: { flex: 1, flexDirection: 'row', justifyContent: 'space-between' },
  col: { alignItems: 'center', gap: space.xs },
  todayLetter: { fontFamily: face.bold },
  dot: { width: DOT, height: DOT, borderRadius: radius.full, alignItems: 'center', justifyContent: 'center' },
  dotRoom: { width: DOT, height: DOT },
  privateRow: { position: 'absolute', left: 0, right: 0, bottom: 0, height: DOT, justifyContent: 'center' },
});
