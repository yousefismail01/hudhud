/**
 * What a task's ayahs mean, beside its mushaf pages on the recite screen (Mushaf | Meaning): each of the
 * task's own ayahs, never the rest of its pages, in the bundled Uthmani text with the translation under it
 * (Saheeh International with its footnotes, lib/translation-files) and Tafsir, which opens Ibn Kathir's
 * passage for it (app/tafsir.tsx). All bundled: it reads offline. Reading here records nothing.
 */
import { memo } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { type AyahRange, ayahRef } from "@/data/quran";
import { arabicDigits } from "@/lib/arabic";
import { ayahText } from "@/lib/quran-text";
import { footnotesOf, useTranslation } from "@/lib/translation-files";
import { translationOf } from "@/lib/translations";
import { feel } from "@/ui/core";
import { color, hue, radius, space } from "@/ui/tokens";
import { Noted } from "@/ui/translation-page";
import { ARABIC, Txt } from "@/ui/type";

type Props = {
  ranges: readonly AyahRange[];
  translation: number;
  active?: number | null;
  onTafsir: (ayah: number) => void;
  onHold?: (ayah: number) => void;
};

const rangesKey = (ranges: readonly AyahRange[]) =>
  ranges.map((r) => `${r.start}-${r.end}`).join(",");

/**
 * Recite redraws every second while its timer runs, with fresh ranges and handlers: redrawn only when the ayahs,
 * the translation or the lit ayah change (the handlers do the same thing each render).
 */
export const TaskMeaning = memo(
  function TaskMeaning({
    ranges,
    translation,
    active,
    onTafsir,
    onHold,
  }: Props) {
    const text = useTranslation(translation, true);
    const rtl = !!translationOf(translation).rtl;
    const ids: number[] = [];
    for (const r of ranges)
      for (let id = r.start; id <= r.end; id++) ids.push(id);
    return (
      <View style={styles.list}>
        {ids.map((id, i) => {
          const ref = ayahRef(id);
          // A surah's name where the list enters it.
          const enters = i === 0 || ayahRef(ids[i - 1]).surah.n !== ref.surah.n;
          return (
            <View key={id}>
              {enters ? (
                <Txt
                  variant="label"
                  tone="emerald"
                  style={styles.surah}
                  accessibilityRole="header"
                >
                  {ref.surah.en}
                </Txt>
              ) : null}
              <Pressable
                onLongPress={onHold ? () => onHold(id) : undefined}
                accessibilityLabel={`${ref.surah.en} ${ref.ayah}`}
                accessibilityHint={onHold ? "Hold for its actions" : undefined}
                style={[styles.ayah, id === active ? styles.active : null]}
              >
                <View style={styles.top}>
                  <Txt variant="micro" tone="muted">
                    {ref.surah.n}:{ref.ayah}
                  </Txt>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Tafsir of ${ref.surah.en} ${ref.ayah}`}
                    hitSlop={10}
                    onPress={() => {
                      feel.press();
                      onTafsir(id);
                    }}
                    style={({ pressed }) => [
                      styles.tafsir,
                      pressed && styles.pressed,
                    ]}
                  >
                    <Txt variant="caption" style={styles.tafsirWord}>
                      Tafsir
                    </Txt>
                  </Pressable>
                </View>
                <Text style={styles.arabic}>
                  {ayahText(id)} ﴿{arabicDigits(ref.ayah)}﴾
                </Text>
                {text.state === "ready" ? (
                  <Noted
                    text={text.texts[id - 1]}
                    footnotes={footnotesOf(translation, id)}
                    rtl={rtl}
                    label={`${ref.surah.en} ${ref.ayah}`}
                  />
                ) : (
                  <Txt variant="body" tone="muted">
                    {text.state === "failed"
                      ? "The translation could not be read."
                      : " "}
                  </Txt>
                )}
              </Pressable>
            </View>
          );
        })}
        <Txt variant="caption" tone="muted" center style={styles.credit}>
          {translationOf(translation).name}
        </Txt>
      </View>
    );
  },
  (a, b) =>
    a.translation === b.translation &&
    a.active === b.active &&
    !!a.onHold === !!b.onHold &&
    rangesKey(a.ranges) === rangesKey(b.ranges),
);

const styles = StyleSheet.create({
  list: { gap: space.xs },
  surah: {
    fontFamily: "HankenGrotesk_700Bold",
    marginTop: space.s,
    marginBottom: space.xs,
  },
  ayah: {
    gap: space.s,
    paddingVertical: space.m,
    paddingHorizontal: space.s,
    borderRadius: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: color.hairline,
  },
  active: { backgroundColor: color.ayahGlass },
  top: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  tafsir: {
    paddingHorizontal: space.s,
    paddingVertical: 2,
    borderRadius: radius.full,
    backgroundColor: color.pillOn,
  },
  tafsirWord: { color: hue.emerald.text, fontFamily: "HankenGrotesk_700Bold" },
  pressed: { opacity: 0.5 },
  arabic: {
    color: color.text,
    fontFamily: ARABIC,
    fontSize: 22,
    lineHeight: 44,
    textAlign: "right",
    writingDirection: "rtl",
  },
  credit: { marginTop: space.s },
});
