import type { SFSymbol } from 'expo-symbols';
import type { ReactNode } from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';

import { spokenText } from '@/lib/labels';
import { Art, type ArtName } from '@/ui/art';
import { Button, feel } from '@/ui/core';
import { GroupedList, ListRow } from '@/ui/list';
import { color, hue, type HueName, opacity, space, useLines } from '@/ui/tokens';
import { face, Txt } from '@/ui/type';

/**
 * The one task detail sheet (owner's redesign, 2026-12-02): new memorization, recent and old review, rescue, and any
 * other piece of the day that has the same parts. One layout, every kind told apart only by what its config gives:
 *
 *   1. the grabber and the round close (the shared `Sheet`);
 *   2. the kind, small, in its colour (`kind.label`, `kind.tone`: the sheet's kicker);
 *   3. the assignment itself as the heading (`title`: a surah over its ayahs, or the first stretch);
 *   4. what else it covers and where (`more`, `pages`), a milestone or the next step (`note`), the engine's marks,
 *      with the kind's own art beside them (`kind.art`; left out at large text, where the words need the width);
 *   5. the facts, compact, in one row (`facts`: how much, how long, what it earns; never one said twice);
 *   6. one raised primary action in the kind's colour (`primary`);
 *   7. the other actions as one grouped list (`actions`): an icon, a label, a chevron only for a row that opens
 *      something (another screen, or more in this sheet).
 *
 * Content decides the height; past the screen it scrolls under the header (`Sheet scroll`). Nothing here works out a
 * figure: the caller passes the plan's own values (CLAUDE.md, "No screen counts again").
 */
export type TaskDetailFact = { value: string; label: string; /** As VoiceOver says it ("12 min" is "12 minutes"). */ spoken?: string };

export type TaskDetailAction = {
  key: string;
  label: string;
  symbol: SFSymbol;
  onPress: () => void;
  /** Opens another screen or more of this sheet: drawn with a chevron. An action that acts at once has none. */
  opens?: boolean;
  /** Removes something or sets it aside: coral. */
  destructive?: boolean;
  hint?: string;
};

export type TaskDetailConfig = {
  kind: { label: string; tone: HueName; art: ArtName };
  /** The assignment: the heading. */
  title: string;
  /** What follows the first stretch, or the ayahs of the surah named ("Ayahs 1–14", "and Al-Qalam 1–16"). */
  more?: string | null;
  /** Its mushaf pages ("pages 562–564"). */
  pages?: string | null;
  /** Lines that add something the heading does not: a milestone, a goal it serves, the new work that follows a review. */
  notes?: readonly { text: string; tone: HueName }[];
  /** The engine's marks, drawn by the caller (they open the reasons). */
  marks?: ReactNode;
  /** What happened to it, for a task already done or set aside ("Done, rated Solid"), in its rating's colour. */
  status?: { text: string; tone?: HueName } | null;
  /** Dimmed art: done or set aside. */
  quiet?: boolean;
  facts: readonly TaskDetailFact[];
  primary: { label: string; onPress: () => void; /** The kind's raised button, or an outline for a quieter way on (done, skipped). */ kind: 'go' | 'outline'; hint?: string } | null;
  actions: readonly TaskDetailAction[];
};

/** Text larger than this gives the art's width to the words (as the featured card does). */
const STACK_SCALE = 1.3;
/** The art beside the summary: a share of the width, with a cap, so a small phone keeps room for the words. */
const ART_SHARE = 0.24;
const ART_MAX = 84;

export { held as heldTitle };

export function TaskDetailBody({ config }: { config: TaskDetailConfig }) {
  const { width, fontScale } = useWindowDimensions();
  const lines = useLines();
  const art = fontScale > STACK_SCALE ? 0 : Math.min(ART_MAX, Math.round(width * ART_SHARE));
  const where = [config.more, config.pages].filter(Boolean);
  const summary = where.length || config.notes?.length || config.marks || config.status;
  return (
    <>
      {summary || art ? (
        <View style={styles.summary}>
          <View style={styles.words}>
            {config.more ? (
              <Txt variant="card" accessibilityLabel={spokenText(held(config.more))} style={styles.more}>
                {held(config.more)}
              </Txt>
            ) : null}
            {config.pages ? (
              <Txt variant="caption" accessibilityLabel={spokenText(capital(config.pages))}>
                {capital(config.pages)}
              </Txt>
            ) : null}
            {config.status ? (
              <Txt variant="caption" style={[styles.status, config.status.tone && { color: hue[config.status.tone].text }]}>
                {config.status.text}
              </Txt>
            ) : null}
            {(config.notes ?? []).map((note) => (
              <Txt key={note.text} variant="caption" tone={note.tone}>
                {note.text}
              </Txt>
            ))}
            {config.marks}
          </View>
          {art ? <Art name={config.kind.art} size={art} style={config.quiet ? styles.quiet : undefined} /> : null}
        </View>
      ) : null}
      {config.facts.length ? (
        <View style={styles.facts} accessible accessibilityLabel={config.facts.map((f) => f.spoken ?? `${f.value} ${f.label}`).join(', ')}>
          {config.facts.map((fact, i) => (
            <View key={fact.label} style={[styles.fact, i > 0 && [styles.factRule, { borderColor: lines.hairline }]]} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
              <Txt variant="label" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.85} style={styles.factValue}>
                {fact.value}
              </Txt>
              <Txt variant="small" tone="muted" numberOfLines={1}>
                {fact.label}
              </Txt>
            </View>
          ))}
        </View>
      ) : null}
      {config.primary ? (
        <Button
          label={config.primary.label}
          kind={config.primary.kind}
          tone={config.primary.kind === 'go' ? config.kind.tone : undefined}
          accessibilityHint={config.primary.hint}
          feedback={config.primary.kind === 'go' ? feel.commit : undefined}
          onPress={config.primary.onPress}
        />
      ) : null}
      {config.actions.length ? (
        <GroupedList>
          {config.actions.map((a) => (
            <ListRow
              key={a.key}
              title={a.label}
              symbol={a.symbol}
              destructive={a.destructive}
              accessibilityHint={a.hint}
              onPress={a.onPress}
              acts={!a.opens}
              spoken={a.label}
            />
          ))}
        </GroupedList>
      ) : null}
    </>
  );
}

/** A surah's name and the ayah number after it kept on one line ("Al-Hashr 10" never leaves "10" alone). */
const held = (words: string) => words.replace(/ (\d)/g, '\u00a0$1');

const capital = (words: string) => (words ? words[0].toUpperCase() + words.slice(1) : words);

const styles = StyleSheet.create({
  // Close under the heading: the summary continues it. The words lead; the art sits at their top.
  summary: { flexDirection: 'row', alignItems: 'flex-start', gap: space.m },
  words: { flex: 1, gap: space.xs },
  more: { fontFamily: face.semibold, color: color.text },
  quiet: { opacity: opacity.disabled },
  status: { fontFamily: face.semibold, color: color.text },
  // No box and no rules above or below: the figures sit in the sheet, parted only by thin rules between them.
  facts: { flexDirection: 'row', paddingVertical: space.xs },
  fact: { flex: 1, alignItems: 'center', gap: space.xxs, paddingHorizontal: space.xs },
  factRule: { borderLeftWidth: StyleSheet.hairlineWidth },
  factValue: { fontFamily: face.semibold },
});
