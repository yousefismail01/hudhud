import { useState } from 'react';
import { KeyboardAvoidingView, Modal, Platform, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { PressScale } from '@/components/motion';
import type { Share } from '@/lib/friends';
import { Button, feel, IconButton } from '@/ui/core';
import { Shape } from '@/ui/shapes';
import { color, hue, margin, radius, space } from '@/ui/tokens';
import { Txt, useType } from '@/ui/type';

const LEVELS: { value: Share; title: string; detail: string; form: number }[] = [
  { value: 'summary', title: 'Summary', detail: 'Your streak, pages kept and level.', form: 0 },
  { value: 'full', title: 'Everything', detail: 'Also what you recited today and how it went.', form: 6 },
];

type Props = {
  visible: boolean;
  initialName: string;
  initialShare: Share;
  /** Shown on the last step's button: "Continue" before a first send, "Save" when editing. */
  doneLabel: string;
  onClose: () => void;
  /** Called once the sheet has fully slid away (iOS), the moment it is safe to present another sheet. */
  onDismissed?: () => void;
  onDone: (name: string, share: Share) => void | Promise<void>;
};

/** Two questions, one at a time: the name friends see, then how much each update carries. */
export function FriendSetup({ visible, initialName, initialShare, doneLabel, onClose, onDismissed, onDone }: Props) {
  const { faces } = useType();
  const [step, setStep] = useState<'name' | 'share'>('name');
  const [name, setName] = useState(initialName);
  const [share, setShare] = useState<Share>(initialShare);
  const [busy, setBusy] = useState(false);
  // Each opening starts from the saved answers.
  const [shown, setShown] = useState(false);
  if (visible !== shown) {
    setShown(visible);
    if (visible) {
      setStep('name');
      setName(initialName);
      setShare(initialShare);
    }
  }
  const ready = name.trim().length > 0;

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose} onDismiss={onDismissed}>
      <SafeAreaView style={styles.screen} edges={['bottom']}>
        <KeyboardAvoidingView style={styles.fill} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <View style={styles.nav}>
            {/* Controls sit on the left; the sheet still closes with a swipe down from either step. */}
            {step === 'share' ? (
              <IconButton symbol="chevron.left" label="Back to your name" onPress={() => setStep('name')} />
            ) : (
              <IconButton symbol="xmark" label="Close" onPress={onClose} />
            )}
          </View>
          {step === 'name' ? (
            <View style={styles.body}>
              <Txt variant="display" accessibilityRole="header">
                What name should your friends see?
              </Txt>
              <TextInput
                value={name}
                onChangeText={setName}
                placeholder="Your name"
                placeholderTextColor={color.faint}
                maxLength={40}
                autoFocus
                autoCapitalize="words"
                autoCorrect={false}
                returnKeyType="done"
                selectionColor={color.text}
                accessibilityLabel="Name your friends will see"
                accessibilityHint="Up to 40 characters"
                onSubmitEditing={() => ready && setStep('share')}
                style={[styles.input, { fontFamily: faces.serif }]}
              />
              <Txt variant="caption">It goes only into the update links you send. You can change it any time.</Txt>
              {/* Directly under the field, as in the reference, so the keyboard can never cover it. */}
              <Button label="Next" disabled={!ready} onPress={() => setStep('share')} style={styles.next} />
            </View>
          ) : (
            <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
              <Txt variant="display" accessibilityRole="header">
                What do you want to share?
              </Txt>
              <Txt variant="body" tone="muted">
                Each update link carries this, and only to the people you send it to.
              </Txt>
              <View style={styles.cards} accessibilityRole="radiogroup">
                {LEVELS.map((level) => {
                  const on = share === level.value;
                  return (
                    <PressScale
                      key={level.value}
                      accessibilityRole="radio"
                      accessibilityLabel={`${level.title}. ${level.detail}`}
                      accessibilityState={{ selected: on }}
                      onPress={() => {
                        feel.select();
                        setShare(level.value);
                      }}
                      style={[styles.card, on && styles.cardOn]}>
                      <Shape form={level.form} tone={on ? 'gold' : 'sand'} size={64} />
                      <View style={styles.cardText}>
                        <Txt variant="title" tone={on ? 'gold' : 'text'}>
                          {level.title}
                        </Txt>
                        <Txt variant="caption">{level.detail}</Txt>
                      </View>
                    </PressScale>
                  );
                })}
              </View>
              <View style={styles.fill} />
              <Button
                label={doneLabel}
                busy={busy}
                onPress={async () => {
                  setBusy(true);
                  try {
                    await onDone(name.trim(), share);
                  } finally {
                    setBusy(false);
                  }
                }}
              />
            </ScrollView>
          )}
        </KeyboardAvoidingView>
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.canvas },
  fill: { flex: 1 },
  nav: { height: 64, paddingHorizontal: margin.screen, flexDirection: 'row', alignItems: 'center' },
  next: { marginTop: space.l },
  body: { flexGrow: 1, paddingHorizontal: margin.screen, paddingBottom: space.l, gap: space.l },
  input: { fontSize: 34, lineHeight: 40, color: color.text, paddingVertical: space.m, minHeight: 56 },
  cards: { gap: space.m, marginTop: space.s },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.l,
    padding: space.xl,
    borderRadius: radius.card,
    borderCurve: 'continuous',
    backgroundColor: color.surface,
    borderWidth: 2,
    borderColor: color.surface,
  },
  cardOn: { borderColor: hue.gold.base, backgroundColor: hue.gold.wash },
  cardText: { flex: 1, gap: space.xs },
});
