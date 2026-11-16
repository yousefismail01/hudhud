import { Image, StyleSheet, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Rise } from '@/components/motion';
import { TopBar } from '@/components/onboarding-parts';
import { Bird, useBirdEvent } from '@/ui/bird';
import { Button, Wash } from '@/ui/core';
import { OnboardingArt } from '@/ui/onboarding-art';
import { color, hue, margin, space, useScheme } from '@/ui/tokens';
import { Txt } from '@/ui/type';

/** The front page's warm off-white, as in the reference's welcome (#2). */
const WARM = color.warm;

/**
 * The way in (reference #2): a framed illustration at the top, a bold
 * headline and a line of grey copy, then one way in. Who the person is
 * (memorizing, keeping, reading) is the first question, not a choice here.
 */
export function Front({ onStart }: { onStart: () => void }) {
  const { width, height } = useWindowDimensions();
  const frame = width - margin.screen * 2;
  const frameHeight = Math.min(frame * 0.86, height * 0.4);
  const bird = Math.round(width * 0.44);
  // The wordmark is one dark teal: on the dark theme it is struck in the readable teal instead.
  const dark = useScheme() === 'dark';
  return (
    <SafeAreaView style={styles.front}>
      {/* The owner's wordmark, the name alone: Hudhud himself is already in the frame below. */}
      <Image source={require('../../assets/images/wordmark.png')} accessibilityRole="image" accessibilityLabel="Hudhud" resizeMode="contain" style={[styles.wordmark, dark && { tintColor: hue.emerald.text }]} />
      {/* Rise, not Pop: a scaled parent hides where Hudhud stands from the stage that flies him in. */}
      <Rise style={[styles.frame, { height: frameHeight }]}>
        <Wash from={color.mintFrom} to={color.mintTo} angle="diagonal" round={22} />
        <OnboardingArt name="buildingPlan" size={frameHeight * 0.86} style={styles.frameArt} />
        <Bird mood="wave" size={bird} arrive from="right" style={styles.frameBird} />
      </Rise>
      <Rise delay={150} style={styles.words}>
        <Txt variant="display" center accessibilityRole="header" lineBreakStrategyIOS="push-out">
          Memorize, review and read the Quran
        </Txt>
        <Txt variant="body" tone="muted" center style={styles.copy}>
          One plan for your day.
        </Txt>
      </Rise>
      <Rise delay={300} style={styles.actions}>
        {/* One way in: who they are (memorizing, keeping, reading) is the first question, with every answer there. */}
        <Button kind="go" label="Get started" onPress={onStart} />
        <Txt variant="caption" center>
          Free. No account needed.
        </Txt>
      </Rise>
    </SafeAreaView>
  );
}

/** The helper's greeting (reference #3): Hudhud large in the middle and one line under him. */
export function Hello({ onBack, onNext }: { onBack: () => void; onNext: () => void }) {
  const { width } = useWindowDimensions();
  useBirdEvent('welcome');
  return (
    <SafeAreaView style={styles.hello}>
      <TopBar onBack={onBack} />
      <View style={styles.helloMiddle}>
        <Bird mood="wave" size={Math.round(width * 0.5)} arrive />
        <Rise delay={300}>
          <Txt variant="voice" center accessibilityRole="header">
            {'Assalamu alaikum! I’m Hudhud.\nI’ll help you keep every ayah you learn.'}
          </Txt>
        </Rise>
      </View>
      <View style={styles.helloFoot}>
        <Button label="Continue" onPress={onNext} />
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  wordmark: { alignSelf: 'center', width: 116, height: 34, marginTop: space.s, marginBottom: -space.m },
  front: { flex: 1, backgroundColor: WARM, paddingHorizontal: margin.screen, gap: space.xl },
  frame: { marginTop: space.l, borderRadius: 22, borderCurve: 'continuous', overflow: 'hidden' },
  frameArt: { position: 'absolute', left: space.s, bottom: space.s },
  frameBird: { position: 'absolute', right: -space.s, bottom: -space.s },
  words: { flex: 1, justifyContent: 'center', gap: space.m },
  copy: { paddingHorizontal: space.l },
  actions: { gap: space.m, paddingBottom: space.s },
  hello: { flex: 1, backgroundColor: color.canvas, paddingHorizontal: margin.screen },
  helloMiddle: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: space.xl },
  helloFoot: { paddingBottom: space.s },
});
