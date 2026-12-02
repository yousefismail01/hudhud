/**
 * Surah names, set the way a printed mushaf sets them.
 *
 * WHERE THESE GO (for whoever builds the screens):
 * - `SurahHeader`: the chapter heading. Use it at the top of a surah's section
 *   on the path, as the recite screen's passage header, as the juz screen's
 *   surah banners, and on the surah screen of the Quran catalogue. Give it
 *   the full content width (it scales to its container); `details={false}`
 *   drops the English line beneath; `night` for the Lock in canvas.
 * - `SurahName`: the Arabic name inside a row or label: Quran catalogue rows,
 *   onboarding's surah picker, juz rows, history entries. Pass the Latin
 *   variant of the text beside it as `size` and it sets itself to look the
 *   same size. Put it at the trailing end of a row, never truncated.
 * - `AyahMark`: the rosette that holds an ayah number, beside a reference like
 *   2:255. `digits="western"` when it sits in a line of Latin text.
 *
 * The ornament is original, geometric only (eight-point stars and a pointed
 * cartouche); no Quranic text, no calligraphy used as decoration.
 */
import { useState } from 'react';
import { type LayoutChangeEvent, type StyleProp, StyleSheet, Text, type TextLayoutEvent, View, type ViewStyle } from 'react-native';
import Svg, { Circle, Defs, G, Line, Path, Pattern, Rect } from 'react-native-svg';

import { surahs, type Surah } from '@/data/quran';
import { arabicDigits, surahTitle } from '@/lib/arabic';
import { hasSurahNameArt, SURAH_NAME_GLYPHS, SURAH_NAME_SCALE, SURAH_NAMES_FONT, surahNameArtWidth } from '@/ui/surah-name-art';
import { color, type HueName, palettes, type Scheme, useScheme } from '@/ui/tokens';
import { ARABIC, ARABIC_TITLE, face, Txt, type Variant } from '@/ui/type';

type SurahRef = Surah | number;
const resolve = (s: SurahRef): Surah => (typeof s === 'number' ? surahs[s - 1] : s);

/** "Surah Al-Baqarah, The Cow, 286 ayahs": one label for a header read aloud. */
export function surahLabel(s: SurahRef): string {
  const surah = resolve(s);
  const meaning = surah.meaning && surah.meaning !== surah.en ? `, ${surah.meaning}` : '';
  return `Surah ${surah.en}${meaning}, ${surah.ayahs} ${surah.ayahs === 1 ? 'ayah' : 'ayahs'}`;
}

// ---------------------------------------------------------------------------
// Running Arabic beside Latin

/**
 * Point size and line height of the Arabic face that look the same size as
 * each Latin variant. Naskh letters sit small on a tall body, so the Arabic is
 * set about a third larger, with room above and below for dots and hamzas.
 * Tuned by eye on an iPhone SE beside Hanken Grotesk.
 */
export const ARABIC_BESIDE: Partial<Record<Variant, { fontSize: number; lineHeight: number }>> = {
  title: { fontSize: 28, lineHeight: 44 },
  voice: { fontSize: 25, lineHeight: 39 },
  body: { fontSize: 21, lineHeight: 33 },
  label: { fontSize: 21, lineHeight: 33 },
  caption: { fontSize: 18, lineHeight: 28 },
};

type SurahNameProps = {
  surah: SurahRef;
  /** The Latin variant of the text it sits beside. */
  size?: 'title' | 'voice' | 'body' | 'label' | 'caption';
  tone?: React.ComponentProps<typeof Txt>['tone'];
  /** Prefix "سورة", as a title. */
  prefix?: boolean;
  style?: React.ComponentProps<typeof Txt>['style'];
};

/** A surah's Arabic name for a row or label, right to left, never cut. */
export function SurahName({ surah, size = 'label', tone, prefix, style }: SurahNameProps) {
  const s = resolve(surah);
  return (
    <Txt
      variant="arabic"
      tone={tone}
      // The row reads its own label; this is the same name again.
      accessibilityLanguage="ar"
      style={[ARABIC_BESIDE[size], styles.name, style]}>
      {prefix ? surahTitle(s) : s.ar}
    </Txt>
  );
}

// ---------------------------------------------------------------------------
// The chapter heading

type Palette = { field: string; lattice: string; frame: string; rule: string; star: string; starFill: string; cartouche: string; ink: string };

function palette(tone: HueName, night: boolean, scheme: Scheme): Palette {
  // SVG takes plain strings, so the heading is drawn from the theme's palette.
  const { color, hue } = palettes[scheme];
  const h = hue[tone];
  if (night) {
    return {
      field: color.nightSurface,
      lattice: color.nightLine,
      frame: hue.gold.base,
      rule: color.nightLine,
      star: hue.gold.base,
      starFill: color.night,
      cartouche: color.night,
      ink: color.nightText,
    };
  }
  const light: Palette = {
    field: h.wash,
    lattice: h.bright,
    frame: h.deep,
    rule: hue.gold.base,
    star: h.deep,
    starFill: hue.gold.bright,
    cartouche: color.canvas,
    ink: h.deep,
  };
  if (scheme === 'dark') {
    // On a dark page the deep shade would vanish: the frame and star take the hue's lit face, the name its readable tint.
    return { ...light, lattice: h.chosen, frame: h.base, star: h.base, ink: h.text };
  }
  return light;
}

/** A pointed cartouche: a long panel whose ends draw in to a point, like an arch laid on its side. */
function cartouchePath(cx: number, cy: number, w: number, h: number): string {
  const l = cx - w / 2;
  const r = cx + w / 2;
  const t = cy - h / 2;
  const b = cy + h / 2;
  const e = h * 0.62; // length of each pointed end
  return [
    `M ${l} ${cy}`,
    `C ${l + e * 0.3} ${cy - h * 0.2} ${l + e * 0.42} ${t} ${l + e} ${t}`,
    `L ${r - e} ${t}`,
    `C ${r - e * 0.42} ${t} ${r - e * 0.3} ${cy - h * 0.2} ${r} ${cy}`,
    `C ${r - e * 0.3} ${cy + h * 0.2} ${r - e * 0.42} ${b} ${r - e} ${b}`,
    `L ${l + e} ${b}`,
    `C ${l + e * 0.42} ${b} ${l + e * 0.3} ${cy + h * 0.2} ${l} ${cy}`,
    'Z',
  ].join(' ');
}

/** An eight-point star: two squares, one turned an eighth. */
function starPath(cx: number, cy: number, r: number): string {
  const pts: string[] = [];
  for (let i = 0; i < 16; i++) {
    const a = (Math.PI / 8) * i - Math.PI / 2;
    const rr = i % 2 === 0 ? r : r * 0.6;
    pts.push(`${(cx + rr * Math.cos(a)).toFixed(2)} ${(cy + rr * Math.sin(a)).toFixed(2)}`);
  }
  return `M ${pts.join(' L ')} Z`;
}

/** A small lozenge, the finial at each point of the cartouche. */
function lozenge(cx: number, cy: number, rx: number, ry: number): string {
  return `M ${cx - rx} ${cy} L ${cx} ${cy - ry} L ${cx + rx} ${cy} L ${cx} ${cy + ry} Z`;
}

/**
 * The band's frame inset and cartouche height: the usual 60–88 pt band keeps 11 pt above and below its cartouche;
 * a band one mushaf line tall (under 60) gets a thin frame and a cartouche nearly its height, as printed.
 */
function bandGeometry(H: number): { inset: number; ch: number } {
  return H >= 60 ? { inset: 5, ch: H - 2 * 11 } : { inset: 2, ch: H - 8 };
}

function Band({ width, height, inner, p }: { width: number; height: number; inner: number; p: Palette }) {
  const W = width;
  const H = height;
  const cy = H / 2;
  const { inset, ch } = bandGeometry(H);
  const tipGap = 7;
  const fieldStart = inset + 6;
  const fieldEnd = (W - inner) / 2 - tipGap;
  const fieldLen = fieldEnd - fieldStart;

  // Stars along each side field, spaced evenly, joined by a strap.
  const r = Math.min(ch * 0.3, 10);
  const period = r * 2.6;
  const count = Math.max(0, Math.floor((fieldLen - r * 0.4) / period));
  const span = (count - 1) * period;
  const firstLeft = fieldStart + (fieldLen - span) / 2;
  const left = Array.from({ length: count }, (_, i) => firstLeft + i * period);
  const right = left.map((x) => W - x);

  return (
    <Svg width={W} height={H} accessible={false}>
      <Defs>
        {/* A fine diamond lattice behind the stars. */}
        <Pattern id="lattice" x={0} y={cy} width={8} height={8} patternUnits="userSpaceOnUse">
          <Path d="M 0 4 L 4 0 L 8 4 L 4 8 Z" fill="none" stroke={p.lattice} strokeOpacity={0.55} strokeWidth={0.75} />
        </Pattern>
      </Defs>
      <Rect x={1} y={1} width={W - 2} height={H - 2} rx={8} fill={p.field} stroke={p.frame} strokeWidth={2} />
      <Rect x={inset} y={inset} width={W - 2 * inset} height={H - 2 * inset} rx={5} fill="url(#lattice)" />
      <Rect x={inset} y={inset} width={W - 2 * inset} height={H - 2 * inset} rx={5} fill="none" stroke={p.rule} strokeWidth={1} />
      {count > 0 ? (
        <G>
          {[left, right].map((xs, side) => (
            <G key={side}>
              <Line
                x1={side === 0 ? fieldStart : W - fieldEnd}
                y1={cy}
                x2={side === 0 ? fieldEnd : W - fieldStart}
                y2={cy}
                stroke={p.star}
                strokeWidth={1}
              />
              {xs.map((x) => (
                <G key={x}>
                  <Path d={starPath(x, cy, r)} fill={p.starFill} stroke={p.star} strokeWidth={1.25} strokeLinejoin="round" />
                  <Circle cx={x} cy={cy} r={r * 0.22} fill={p.star} />
                </G>
              ))}
              {xs.slice(0, -1).map((x) => (
                <Path key={`d${x}`} d={lozenge(side === 0 ? x + period / 2 : x - period / 2, cy, r * 0.32, r * 0.5)} fill={p.star} />
              ))}
            </G>
          ))}
        </G>
      ) : null}
      <Path d={cartouchePath(W / 2, cy, inner, ch)} fill={p.cartouche} stroke={p.frame} strokeWidth={2} strokeLinejoin="round" />
      <Path d={cartouchePath(W / 2, cy, inner - 9, ch - 7)} fill="none" stroke={p.rule} strokeWidth={1} />
      <Path d={lozenge((W - inner) / 2 - 4, cy, 4, 3.5)} fill={p.frame} />
      <Path d={lozenge((W + inner) / 2 + 4, cy, 4, 3.5)} fill={p.frame} />
    </Svg>
  );
}

type SurahHeaderProps = {
  surah: SurahRef;
  /** Show the transliterated name, meaning and ayah count beneath. Defaults to true. */
  details?: boolean;
  /** Prefix "سورة", as a mushaf does. Defaults to true. */
  prefix?: boolean;
  /** The colour of the band. Emerald by default; blue for old review, and so on. */
  tone?: HueName;
  /** On the dark Lock in canvas. */
  night?: boolean;
  /** A fixed band height (the mushaf's title line); otherwise sized from the width. */
  height?: number;
  style?: StyleProp<ViewStyle>;
};

/**
 * The mushaf-style chapter heading: an ornamental band with the Arabic name
 * in a cartouche at its centre. Fills its container's width.
 */
export function SurahHeader({ surah, details = true, prefix = true, tone = 'emerald', night = false, height: fixedHeight, style }: SurahHeaderProps) {
  const s = resolve(surah);
  // The calligraphic name (QUL's surah-name font, "سورة …" drawn as one glyph) where the set has it; Al-Fatihah is not in it and keeps the type.
  const art = prefix && hasSurahNameArt(s);
  const title = art ? SURAH_NAME_GLYPHS[s.n] : prefix ? surahTitle(s) : s.ar;
  const [width, setWidth] = useState(0);
  // The title's natural width at 1 pt, measured once, so the cartouche can be sized to it.
  const [measured, setPerPoint] = useState(0);
  // The glyph's width is known from the font's own tables.
  const perPoint = art ? surahNameArtWidth(s, 1) : measured;
  const p = palette(tone, night, useScheme());

  const height = fixedHeight ?? Math.round(Math.min(88, Math.max(60, width * 0.2)));
  // The cartouche leaves the band a margin in proportion (11 pt each side at the usual 60–88).
  const { ch } = bandGeometry(height);
  const ends = ch * 0.62 * 2; // the pointed ends hold no text
  // Narrow bands give the side fields up to the name.
  const maxInner = width < 260 ? width - 26 : width * 0.74;
  const minInner = Math.min(width * 0.6, maxInner);
  // In a band one mushaf line tall (`height` given) the name is sized to the cartouche inside it, with a margin,
  // so it reads as large as it can without touching the frame.
  let size = fixedHeight && art ? Math.floor((ch - 6) * 0.86) : Math.round(height * (art ? 0.62 : 0.37));
  if (perPoint > 0) {
    const room = maxInner - ends - 8;
    size = Math.min(size, Math.floor(room / perPoint));
  }
  const textWidth = perPoint * size;
  const inner = Math.min(maxInner, Math.max(minInner, textWidth + ends + 16));

  const onLayout = (e: LayoutChangeEvent) => setWidth(Math.round(e.nativeEvent.layout.width));
  const onMeasure = (e: TextLayoutEvent) => {
    const line = e.nativeEvent.lines[0];
    if (line && line.width > 0) setPerPoint(line.width / MEASURE_SIZE);
  };

  return (
    <View
      accessible
      accessibilityRole="header"
      accessibilityLabel={surahLabel(s)}
      style={[styles.header, style]}
      onLayout={onLayout}>
      {/* Measures the title off screen at a fixed size. */}
      <View style={styles.measure} pointerEvents="none">
        {art ? null : (
          <Text onTextLayout={onMeasure} style={[styles.title, { fontSize: MEASURE_SIZE, lineHeight: MEASURE_SIZE * 2 }]} allowFontScaling={false}>
            {title}
          </Text>
        )}
      </View>
      {width > 0 ? (
        <View style={{ width, height }}>
          <Band width={width} height={height} inner={inner} p={p} />
          <View style={[StyleSheet.absoluteFill, styles.center]} pointerEvents="none">
            <Text
              allowFontScaling={false}
              numberOfLines={1}
              style={[
                styles.title,
                {
                  fontSize: size,
                  lineHeight: Math.round(size * 1.9),
                  color: p.ink,
                  opacity: perPoint > 0 ? 1 : 0,
                  // Naskh ink sits below the middle of its line box; lift it to look centred.
                  transform: [{ translateY: -size * 0.08 }],
                },
                // The artwork `size` tall: its line box is exactly its ink (ui/surah-name-art).
                art && { fontFamily: SURAH_NAMES_FONT, fontSize: size * SURAH_NAME_SCALE, lineHeight: size, transform: [], writingDirection: 'ltr' },
              ]}>
              {title}
            </Text>
          </View>
        </View>
      ) : (
        <View style={{ height: 60 }} />
      )}
      {details ? (
        <View style={styles.details}>
          <Txt variant="label" tone={night ? 'nightText' : 'text'} center>
            {s.en}
          </Txt>
          <Txt variant="caption" tone={night ? 'nightMuted' : 'muted'} center>
            {s.meaning && s.meaning !== s.en ? `${s.meaning} · ` : ''}
            {s.ayahs} {s.ayahs === 1 ? 'ayah' : 'ayahs'}
          </Txt>
        </View>
      ) : null}
    </View>
  );
}
const MEASURE_SIZE = 40;

// ---------------------------------------------------------------------------
// The ayah-number rosette

type AyahMarkProps = {
  /** The ayah number inside the rosette. */
  n: number;
  /** Arabic-Indic digits (as in a mushaf) or Western, to sit in Latin text. */
  digits?: 'arabic' | 'western';
  /** Diameter in points. */
  size?: number;
  tone?: HueName;
  night?: boolean;
};

/** A twelve-lobed rosette path. */
function rosettePath(c: number, r: number, lobes: number, depth: number): string {
  const parts: string[] = [];
  for (let i = 0; i <= lobes; i++) {
    const a = ((Math.PI * 2) / lobes) * i - Math.PI / 2;
    const x = c + r * depth * Math.cos(a);
    const y = c + r * depth * Math.sin(a);
    if (i === 0) {
      parts.push(`M ${x.toFixed(2)} ${y.toFixed(2)}`);
    } else {
      const m = a - Math.PI / lobes;
      const cx = c + r * 1.08 * Math.cos(m);
      const cyy = c + r * 1.08 * Math.sin(m);
      parts.push(`Q ${cx.toFixed(2)} ${cyy.toFixed(2)} ${x.toFixed(2)} ${y.toFixed(2)}`);
    }
  }
  return parts.join(' ') + ' Z';
}

/** The rosette that holds an ayah number, after the medallions that end each ayah in a mushaf. */
export function AyahMark({ n, digits = 'arabic', size = 30, tone = 'gold', night = false }: AyahMarkProps) {
  const scheme = useScheme();
  const { hue } = palettes[scheme];
  const h = hue[tone];
  const line = scheme === 'dark' ? h.base : h.deep;
  const c = size / 2;
  const r = size / 2 - 1.5;
  const text = digits === 'arabic' ? arabicDigits(n) : String(n);
  const chars = text.length;
  const arabic = digits === 'arabic';
  const fontSize = size * (chars <= 1 ? 0.46 : chars === 2 ? 0.38 : 0.28) * (arabic ? 1.1 : 1);
  return (
    <View accessible accessibilityLabel={`Ayah ${n}`} style={{ width: size, height: size }}>
      <Svg width={size} height={size}>
        <Path d={rosettePath(c, r, 12, 0.88)} fill={night ? color.nightSurface : h.wash} stroke={night ? hue.gold.base : line} strokeWidth={1.25} />
        <Circle cx={c} cy={c} r={r * 0.72} fill={night ? color.night : palettes[scheme].color.canvas} stroke={night ? hue.gold.base : line} strokeWidth={1} />
      </Svg>
      <View style={[StyleSheet.absoluteFill, styles.center]}>
        <Text
          allowFontScaling={false}
          style={{
            fontFamily: arabic ? ARABIC : face.bold,
            fontSize,
            lineHeight: Math.round(fontSize * (arabic ? 1.7 : 1.25)),
            color: night ? color.nightText : h.text,
            textAlign: 'center',
            transform: [{ translateY: arabic ? -fontSize * 0.06 : 0 }],
          }}>
          {text}
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  name: { flexShrink: 0, textAlign: 'right' },
  header: { alignSelf: 'stretch' },
  measure: { position: 'absolute', top: 0, left: 0, width: 4000, opacity: 0, flexDirection: 'row' },
  center: { alignItems: 'center', justifyContent: 'center' },
  title: { fontFamily: ARABIC_TITLE, writingDirection: 'rtl', textAlign: 'center' },
  details: { marginTop: 10, gap: 1 },
});
