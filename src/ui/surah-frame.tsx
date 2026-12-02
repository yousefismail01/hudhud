/**
 * A surah's title in the mushaf (ui/mushaf-page.tsx), in the owner's frame (assets-src/surah-frame/: a band with a
 * central cartouche and a medallion either side; scripts/build-surah-frame.py): the calligraphic name (QUL's
 * surah-name font, ui/surah-name-art) centred in the cartouche, or the name in type where the font has none
 * (Al-Fatihah). The frame keeps its proportions, centred in the room it is given.
 */
import { Text, View } from 'react-native';
import Svg, { Ellipse, Path, Rect } from 'react-native-svg';

import { surahs } from '@/data/quran';
import { FRAME_BAND, FRAME_CARTOUCHE, FRAME_MEDALLIONS, FRAME_OUTLINE, FRAME_TRANSFORM, FRAME_VIEWBOX } from '@/ui/surah-frame-art';
import { hasSurahNameArt, SURAH_NAME_GLYPHS, SURAH_NAME_SCALE, SURAH_NAMES_FONT, surahNameArtWidth } from '@/ui/surah-name-art';
import { usePalette } from '@/ui/tokens';
import { ARABIC_TITLE } from '@/ui/type';

const [, , VIEW_W, VIEW_H] = FRAME_VIEWBOX.split(' ').map(Number);

export function SurahFrame({ surah, width, height }: { surah: number; width: number; height: number }) {
  const palette = usePalette();
  const s = surahs[surah - 1];
  // The frame at its own proportions, as large as fits.
  const scale = Math.min(width / VIEW_W, height / VIEW_H);
  const w = VIEW_W * scale;
  const h = VIEW_H * scale;
  // The cartouche in points: the name's room, with a margin.
  const field = { width: FRAME_CARTOUCHE.width * scale, height: FRAME_CARTOUCHE.height * scale, top: FRAME_CARTOUCHE.y * scale };
  const art = hasSurahNameArt(s);
  // The calligraphy's own box is taller than its ink: sized past the cartouche's height, then held inside its width.
  let size = Math.floor(field.height * (art ? 1.15 : 0.78));
  if (art) size = Math.min(size, Math.floor((field.width * 0.8) / surahNameArtWidth(s, 1)));
  return (
    <View style={{ width, height, alignItems: 'center', justifyContent: 'center' }} accessible accessibilityRole="header" accessibilityLabel={`Surah ${s.en}`}>
      <View style={{ width: w, height: h }}>
        <Svg width={w} height={h} viewBox={FRAME_VIEWBOX}>
          <Rect {...FRAME_BAND} fill={palette.color.surahFrameBand} />
          <Rect {...FRAME_CARTOUCHE} fill={palette.color.surahFrameField} />
          {FRAME_MEDALLIONS.map((m) => (
            <Ellipse key={m.cx} {...m} fill={palette.color.surahFrameField} />
          ))}
          <Path d={FRAME_OUTLINE} transform={FRAME_TRANSFORM} fill={palette.color.surahFrameLine} />
        </Svg>
        <View style={{ position: 'absolute', left: (w - field.width) / 2, top: field.top, width: field.width, height: field.height, alignItems: 'center', justifyContent: 'center' }} pointerEvents="none">
          <Text
            allowFontScaling={false}
            numberOfLines={1}
            style={
              art
                ? { fontFamily: SURAH_NAMES_FONT, fontSize: size * SURAH_NAME_SCALE, lineHeight: size, color: palette.color.surahFrameLine, writingDirection: 'ltr' }
                : { fontFamily: ARABIC_TITLE, fontSize: size * 0.62, lineHeight: size, color: palette.color.surahFrameLine, writingDirection: 'rtl' }
            }>
            {art ? SURAH_NAME_GLYPHS[s.n] : `سورة ${s.ar}`}
          </Text>
        </View>
      </View>
    </View>
  );
}
