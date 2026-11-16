import { Image, StyleSheet, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Rise } from '@/components/motion';
import { TopBar } from '@/components/onboarding-parts';
import { Bird, useBirdEvent } from '@/ui/bird';
import { Button, Wash } from '@/ui/core';
import { OnboardingArt } from '@/ui/onboarding-art';
import { margin, space } from '@/ui/tokens';
import { Txt } from '@/ui/type';

/** The front page's warm off-white, as in the reference's welcome (#2). */
const WARM = '#F7F5F3';

/**
 * The way in (reference #2): a framed illustration at the top, a bold
 * headline and a line of grey copy, then two stacked choices. Starting to
 * memorize and keeping what you know both lead on; the second answers the
 * first question for you.
 */
export function Front({ onStart, onKeep, onRead }: { onStart: () => void; onKeep: () => void; onRead?: () => void }) {
  const { width, height } = useWindowDimensions();
  const frame = width - margin.screen * 2;
  const frameHeight = Math.min(frame * 0.86, height * 0.4);
  const bird = Math.round(width * 0.44);
  return (
    <SafeAreaView style={styles.front}>
      {/* The owner's wordmark, the name alone: Hudhud himself is already in the frame below. */}
      <Image source={require('../../assets/images/wordmark.png')} accessibilityRole="image" accessibilityLabel="Hudhud" resizeMode="contain" style={styles.wordmark} />
      {/* Rise, not Pop: a scaled parent hides where Hudhud stands from the stage that flies him in. */}
      <Rise style={[styles.frame, { height: frameHeight }]}>
        <Wash from="#E4F8F1" to="#BDEFE0" angle="diagonal" round={22} />
        <OnboardingArt name="buildingPlan" size={frameHeight * 0.86} style={styles.frameArt} />
        <Bird mood="wave" size={bird} arrive from="right" style={styles.frameBird} />
      </Rise>
      <Rise delay={150} style={styles.words}>
        <Txt variant="display" center accessibilityRole="header" lineBreakStrategyIOS="push-out">
          Memorize the Quran, and keep it for life
        </Txt>
        <Txt variant="body" tone="muted" center style={styles.copy}>
          Review first. New ayahs after.
        </Txt>
      </Rise>
      <Rise delay={300} style={styles.actions}>
        <Button kind="go" label="I’m starting to memorize" onPress={onStart} />
        <Button kind="outline" label="I’m keeping what I know" onPress={onKeep} />
        {/* Reading the whole Quran (a khatm), with no hifz: it answers the first question too. */}
        {onRead ? <Button kind="text" label="I just want to read it" onPress={onRead} /> : null}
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
  hello: { flex: 1, backgroundColor: '#FFFFFF', paddingHorizontal: margin.screen },
  helloMiddle: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: space.xl },
  helloFoot: { paddingBottom: space.s },
});
