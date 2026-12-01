/**
 * A milestone in the friends' feed (lib/social/activity): who, what, when, and the reactions. On a friend's entry the
 * three words are buttons (one chosen at most, tap again to take it back); on the viewer's own, who reacted, quietly.
 * A tap answers at once (`useReactions`) and is undone if the server says no.
 */
import { SymbolView } from 'expo-symbols';
import { useCallback, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { entryLine, type FeedEntry, feedDay, MILESTONE_SYMBOL, type Reaction, REACTION_WORD, reactionRefusal, REACTIONS, withReaction } from '@/lib/social/activity';
import type { SocialOps } from '@/state/social';
import { Avatar } from '@/ui/avatar';
import { feel } from '@/ui/core';
import { AvatarStack, nameOf } from '@/ui/social';
import type { Act } from '@/ui/social-hooks';
import { color, control, hue, icon, opacity, radius, space } from '@/ui/tokens';
import { face, Txt } from '@/ui/type';

type Mark = Pick<FeedEntry, 'reactions' | 'myReaction'>;

/** Reactions chosen here and not yet read back from the server, by milestone. */
export function useReactions(ops: Pick<SocialOps, 'reactMilestone'>, act: Act) {
  const [marks, setMarks] = useState<ReadonlyMap<number, Mark>>(() => new Map());
  const shown = useCallback(<E extends FeedEntry>(entry: E): E => {
    const mark = marks.get(entry.id);
    return mark ? { ...entry, ...mark } : entry;
  }, [marks]);
  const react = useCallback(
    (entry: FeedEntry, kind: Reaction) => {
      const before = marks.get(entry.id) ?? { reactions: entry.reactions, myReaction: entry.myReaction };
      const next = before.myReaction === kind ? null : kind;
      const after = withReaction(before, next);
      feel.select();
      setMarks((m) => new Map(m).set(entry.id, after));
      void act.run(`react:${entry.id}`, () => ops.reactMilestone(entry.id, next), { refuse: reactionRefusal }).then((answer) => {
        if (answer === null) setMarks((m) => new Map(m).set(entry.id, before));
      });
    },
    [marks, ops, act],
  );
  return { shown, react };
}

/** One entry: the person, what they did and when, then the reactions. */
export function FeedRow({ entry, today, onReact, onOpen }: { entry: FeedEntry; today: string; onReact: (kind: Reaction) => void; onOpen?: () => void }) {
  const name = nameOf(entry.profile);
  const line = entryLine(entry, name);
  const when = feedDay(entry.day, today);
  const total = REACTIONS.reduce((n, r) => n + (entry.reactions[r] ?? 0), 0);
  const head = (
    <>
      <View>
        <Avatar avatar={entry.profile.avatar} of={entry.profile} size={40} />
        <View style={[styles.badge, { backgroundColor: hue.gold.solid }]}>
          <SymbolView accessible={false} name={MILESTONE_SYMBOL[entry.kind]} size={icon.xs - 3} weight="bold" tintColor={hue.gold.ink} />
        </View>
      </View>
      <View style={styles.text}>
        <Txt variant="label" style={styles.line}>
          {line}
        </Txt>
        <Txt variant="caption">{when}</Txt>
      </View>
    </>
  );
  return (
    <View style={styles.row}>
      {onOpen && !entry.mine ? (
        <Pressable accessibilityRole="button" accessibilityLabel={`${line}, ${when}`} accessibilityHint="Opens their page" onPress={onOpen} style={({ pressed }) => [styles.head, pressed && { opacity: opacity.pressedFace }]}>
          {head}
        </Pressable>
      ) : (
        <View style={styles.head} accessible accessibilityLabel={`${line}, ${when}`}>
          {head}
        </View>
      )}
      {entry.mine ? (
        total > 0 ? (
          <View style={styles.mine} accessible accessibilityLabel={reactedWords(entry)}>
            {entry.reactors && entry.reactors.length > 0 ? <AvatarStack people={entry.reactors} size={20} /> : null}
            <Txt variant="caption">{reactedWords(entry)}</Txt>
          </View>
        ) : null
      ) : (
        <View style={styles.pills}>
          {REACTIONS.map((kind) => {
            const on = entry.myReaction === kind;
            const n = entry.reactions[kind] ?? 0;
            return (
              <Pressable
                key={kind}
                accessibilityRole="button"
                accessibilityLabel={`${REACTION_WORD[kind]}${n ? `, ${n}` : ''}`}
                accessibilityState={{ selected: on }}
                hitSlop={{ top: space.m, bottom: space.m, left: space.xxs, right: space.xxs }}
                onPress={() => onReact(kind)}
                style={({ pressed }) => [styles.pill, { backgroundColor: on ? hue.emerald.wash : color.surface }, pressed && { opacity: opacity.pressedFace }]}>
                <Txt variant="caption" tone={on ? 'emerald' : 'text'} style={styles.pillText}>
                  {n ? `${REACTION_WORD[kind]} ${n}` : REACTION_WORD[kind]}
                </Txt>
              </Pressable>
            );
          })}
        </View>
      )}
    </View>
  );
}

/** "MashaAllah · 2, BarakAllah · 1" on the viewer's own milestone. */
function reactedWords(entry: FeedEntry): string {
  return REACTIONS.filter((r) => entry.reactions[r])
    .map((r) => `${REACTION_WORD[r]} ${entry.reactions[r]}`)
    .join(', ');
}

const styles = StyleSheet.create({
  row: { gap: space.s, paddingHorizontal: space.l, paddingVertical: space.m },
  head: { flexDirection: 'row', alignItems: 'center', gap: space.m },
  text: { flex: 1, gap: space.xxs },
  line: { fontFamily: face.semibold },
  badge: { position: 'absolute', right: -4, bottom: -4, width: 20, height: 20, borderRadius: radius.full, alignItems: 'center', justifyContent: 'center' },
  pills: { flexDirection: 'row', flexWrap: 'wrap', gap: space.xs },
  pill: { minHeight: control.minTouch - space.l, paddingHorizontal: space.s + space.xxs, borderRadius: radius.full, justifyContent: 'center' },
  pillText: { fontFamily: face.semibold },
  mine: { flexDirection: 'row', alignItems: 'center', gap: space.s },
});
