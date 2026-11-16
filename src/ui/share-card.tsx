/**
 * Share cards: one design for everything a reciter may want to show someone.
 * The owner's art large, one line, the Hudhud wordmark small, and nothing
 * else: no handle, no totals, no Quranic text, no people. The colours are
 * fixed (tokens with equal pairs), so the image is the same on every phone and
 * in both themes.
 *
 * `ShareCard` takes plain props (an art node, a line, an optional caption), so
 * anything new (a goal reached, say) is a card by passing its own art and words.
 * `ShareCardButton` is the whole of it for a screen: a Share button that keeps
 * the card mounted out of sight, captures it as a square PNG
 * (react-native-view-shot, as the streak card does) and hands it to the system
 * share sheet. Nothing is shared without the tap.
 */
import * as Device from 'expo-device';
import * as Sharing from 'expo-sharing';
import { type ComponentRef, type ReactNode, type RefObject, useRef, useState } from 'react';
import { Platform, Share, type StyleProp, StyleSheet, View, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { captureRef } from 'react-native-view-shot';

import { SHARE_PIXELS } from '@/lib/share-card';
import { Glow, Wordmark } from '@/ui/art';
import { Button, feel, Wash } from '@/ui/core';
import { color, type HueName } from '@/ui/tokens';
import { face, Txt } from '@/ui/type';

/** The card's side in points while it waits out of sight; the image is scaled to `SHARE_PIXELS`. */
const CARD = 360;

export type ShareCardProps = {
  /** The art, drawn at `artSize(size)`: an `Art`, a `MedalArt`, an `Emblem`. */
  art: ReactNode;
  /** The one line: "Al-Mulk memorized". */
  line: string;
  /** A second, small line, for a card that needs one (a goal's date, say). Most have none. */
  caption?: string;
  /** The card's side in points. */
  size?: number;
};

/** The side of the art for a card of this size: pass it to the art node. */
export const artSize = (size: number = CARD) => Math.round(size * 0.56);

/** The card itself: a square, the same in both themes. */
export function ShareCard({ art, line, caption, size = CARD }: ShareCardProps) {
  const box = artSize(size);
  return (
    <View style={[styles.card, { width: size, height: size, paddingTop: size * 0.07, paddingBottom: size * 0.065 }]} accessible accessibilityRole="image" accessibilityLabel={`${line}. Hudhud`}>
      <Wash from={color.cardFrom} to={color.cardTo} />
      <View style={{ width: box, height: box, alignItems: 'center', justifyContent: 'center' }}>
        <View style={{ position: 'absolute', top: -box * 0.14, left: -box * 0.14 }}>
          <Glow size={box * 1.28} color={color.cardGlow} strength={0.95} />
        </View>
        {art}
      </View>
      <View style={[styles.words, { paddingHorizontal: size * 0.08 }]}>
        <Txt
          allowFontScaling={false}
          center
          numberOfLines={2}
          adjustsFontSizeToFit
          minimumFontScale={0.6}
          style={{ fontFamily: face.bold, fontSize: size * 0.085, lineHeight: size * 0.1, letterSpacing: -size * 0.0015, color: color.onArt }}>
          {line}
        </Txt>
        {caption ? (
          <Txt allowFontScaling={false} center numberOfLines={1} adjustsFontSizeToFit style={{ fontFamily: face.semibold, fontSize: size * 0.045, lineHeight: size * 0.06, color: color.cardMuted }}>
            {caption}
          </Txt>
        ) : null}
      </View>
      <Wordmark width={size * 0.2} fixed />
    </View>
  );
}

/**
 * On an iOS Simulator the share sheet is not opened (see components/export-data:
 * the simulators' sharing service can hang the app for good). The image is
 * still made, so a card can be checked there.
 */
const NO_SHARE_SHEET = Platform.OS === 'ios' && !Device.isDevice;

export type ShareOutcome = { status: 'shared' | 'simulator'; uri: string } | { status: 'words' | 'failed' };

/** Captures a mounted card as a square PNG and opens the share sheet with it. `message` goes alone when no image could be made. */
export async function shareCardImage(card: RefObject<ComponentRef<typeof View> | null>, message: string): Promise<ShareOutcome> {
  let uri: string;
  try {
    uri = await captureRef(card, { format: 'png', quality: 1, result: 'tmpfile', width: SHARE_PIXELS, height: SHARE_PIXELS });
  } catch {
    if (NO_SHARE_SHEET) return { status: 'failed' };
    // No image to send: the words still go.
    try {
      await Share.share({ message });
      return { status: 'words' };
    } catch {
      return { status: 'failed' };
    }
  }
  if (NO_SHARE_SHEET) return { status: 'simulator', uri };
  try {
    if (!(await Sharing.isAvailableAsync())) throw new Error('Sharing is not available');
    await Sharing.shareAsync(uri, { mimeType: 'image/png', UTI: 'public.png', dialogTitle: message });
    return { status: 'shared', uri };
  } catch {
    return { status: 'failed' };
  }
}

type ShareCardButtonProps = Omit<ShareCardProps, 'size' | 'art'> & {
  /** The art for a card of this size (`artSize()` of the hidden card). */
  art: (size: number) => ReactNode;
  /** What goes with the image where words are taken: "Al-Mulk memorized on Hudhud". */
  message: string;
  label?: string;
  kind?: 'outline' | 'text';
  tone?: HueName;
  small?: boolean;
  /** Told what came of it: the dev bench shows the image made. */
  onOutcome?: (outcome: ShareOutcome) => void;
  style?: StyleProp<ViewStyle>;
};

/** A Share button for one card. The card waits out of sight, already drawn, so the image is ready at the tap. */
export function ShareCardButton({ art, line, caption, message, label = 'Share', kind = 'outline', tone, small, onOutcome, style }: ShareCardButtonProps) {
  const card = useRef<ComponentRef<typeof View>>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  const share = async () => {
    if (busy) return;
    setBusy(true);
    setNote(null);
    const outcome = await shareCardImage(card, message);
    setBusy(false);
    if (outcome.status === 'failed') {
      feel.error();
      setNote('Could not share. Try again.');
    } else if (outcome.status === 'simulator') setNote('Simulator: image made. Sharing needs a phone.');
    onOutcome?.(outcome);
  };

  return (
    <View style={style}>
      <Button kind={kind} tone={tone} small={small} symbol={kind === 'outline' ? 'square.and.arrow.up' : undefined} label={label} busy={busy} accessibilityHint="Shares a picture of this" onPress={() => void share()} />
      {note ? (
        <Txt variant="caption" center style={styles.note}>
          {note}
        </Txt>
      ) : null}
      {/* Out of sight and out of VoiceOver's way, but drawn: a view that is not laid out cannot be captured. */}
      <View style={styles.hidden} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <View ref={card} collapsable={false}>
          <ShareCard art={art(artSize(CARD))} line={line} caption={caption} size={CARD} />
        </View>
      </View>
    </View>
  );
}

/** Share in the top corner of a celebration, where it takes no room from the moment itself. */
export function ShareCorner(props: Omit<ShareCardButtonProps, 'kind' | 'style'>) {
  const insets = useSafeAreaInsets();
  return <ShareCardButton {...props} kind="text" style={[styles.corner, { top: insets.top + 4 }]} />;
}

const styles = StyleSheet.create({
  corner: { position: 'absolute', right: 8, zIndex: 2, alignItems: 'flex-end' },
  card: { alignItems: 'center', justifyContent: 'space-between', overflow: 'hidden', backgroundColor: color.cardFrom },
  words: { alignSelf: 'stretch', alignItems: 'center' },
  note: { marginTop: 4 },
  hidden: { position: 'absolute', left: -10000, top: 0, width: CARD, height: CARD },
});
