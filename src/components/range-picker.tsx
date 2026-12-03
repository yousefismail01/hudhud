import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { type AyahRange, surahs } from '@/data/quran';
import { titleOfRanges } from '@/lib/labels';
import { findSurahs, rangeOfPick } from '@/lib/social/range';
import { Button } from '@/ui/core';
import { Chips, Field, Group, Row } from '@/ui/social';
import { space } from '@/ui/tokens';
import { Txt } from '@/ui/type';

/**
 * A stretch of the Quran for a teacher to set or check: find a surah by name
 * or number, then all of it or some ayahs. Tells its parent the stretch as it
 * becomes one (null until then). `onSearch` is told as the surah search is focused or typed in, so a page can
 * bring the field and its matches above the keyboard.
 */
export function RangePicker({ onChange, onSearch }: { onChange: (range: AyahRange | null) => void; onSearch?: () => void }) {
  const [query, setQuery] = useState('');
  const [surah, setSurah] = useState<number | null>(null);
  const [part, setPart] = useState<'all' | 'some'>('all');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');

  const tell = (next: { surah?: number | null; part?: 'all' | 'some'; from?: string; to?: string }) => {
    const s = next.surah === undefined ? surah : next.surah;
    const p = next.part ?? part;
    const a = next.from ?? from;
    const b = next.to ?? to;
    // "Some ayahs" with neither end typed is not a choice yet.
    onChange(p === 'all' ? rangeOfPick(s) : a.trim() || b.trim() ? rangeOfPick(s, a, b) : null);
  };

  if (!surah) {
    const matches = findSurahs(query);
    return (
      <View style={styles.wrap}>
        <Field
          label="Surah"
          placeholder="Name or number"
          value={query}
          onChangeText={(text) => {
            setQuery(text);
            onSearch?.();
          }}
          onFocus={onSearch}
          autoCorrect={false}
          autoComplete="off"
          returnKeyType="search"
        />
        <Group>
          {matches.map((s) => (
            <Row
              key={s.n}
              title={`${s.n}. ${s.en}`}
              sub={`${s.ayahs} ayahs`}
              onPress={() => {
                setSurah(s.n);
                tell({ surah: s.n });
              }}
            />
          ))}
        </Group>
        {query.trim() && matches.length === 0 ? <Txt variant="caption">No surah by that name.</Txt> : null}
      </View>
    );
  }

  const chosen = surahs[surah - 1];
  const range = part === 'all' ? rangeOfPick(surah) : from.trim() || to.trim() ? rangeOfPick(surah, from, to) : null;
  return (
    <View style={styles.wrap}>
      <Group title="Surah">
        <Row
          title={`${chosen.n}. ${chosen.en}`}
          sub={`${chosen.ayahs} ayahs`}
          right={
            <Button
              small
              kind="outline"
              label="Change"
              onPress={() => {
                setSurah(null);
                setPart('all');
                setFrom('');
                setTo('');
                tell({ surah: null, part: 'all', from: '', to: '' });
              }}
            />
          }
        />
      </Group>
      <Chips
        options={[
          { key: 'all', label: 'All of it' },
          { key: 'some', label: 'Some ayahs' },
        ]}
        value={part}
        onChange={(next) => {
          setPart(next);
          tell({ part: next });
        }}
      />
      {part === 'some' ? (
        <>
          <View style={styles.pair}>
            <View style={styles.half}>
              <Field
                label="From ayah"
                placeholder="1"
                value={from}
                onChangeText={(text) => {
                  setFrom(text);
                  tell({ from: text });
                }}
                keyboardType="number-pad"
                maxLength={3}
              />
            </View>
            <View style={styles.half}>
              <Field
                label="To ayah"
                placeholder={String(chosen.ayahs)}
                value={to}
                onChangeText={(text) => {
                  setTo(text);
                  tell({ to: text });
                }}
                keyboardType="number-pad"
                maxLength={3}
              />
            </View>
          </View>
          <Txt variant="caption" tone={range || !(from.trim() || to.trim()) ? undefined : 'coral'}>
            {range ? titleOfRanges([range]) : from.trim() || to.trim() ? `Ayahs 1 to ${chosen.ayahs} only.` : 'Type the first and last ayah.'}
          </Txt>
        </>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: space.m },
  pair: { flexDirection: 'row', gap: space.m },
  half: { flex: 1 },
});
