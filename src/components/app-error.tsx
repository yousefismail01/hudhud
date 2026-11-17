import { reloadAppAsync } from 'expo';
import { type ErrorBoundaryProps } from 'expo-router';
import { router } from '@/lib/router';
import * as SplashScreen from 'expo-splash-screen';
import { Component, useEffect, useMemo, type ErrorInfo, type ReactNode } from 'react';
import { Image, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { previewError, recordError } from '@/lib/error-log';
import { describeRecord, type ErrorSource } from '@/lib/last-error';
import { Button, Wash } from '@/ui/core';
import { HUDHUD_FRAMES } from '@/ui/hudhud';
import { color, hue, margin, radius, space } from '@/ui/tokens';
import { Txt } from '@/ui/type';

/**
 * What the reciter sees when a screen fails to draw, in place of the app
 * closing: the startup error's form (Hudhud comforting, a short title, one
 * line, Try again), with the error small underneath for a report.
 *
 * It must not fail for the reason the screen did, so it reads nothing from the
 * store, the account or the navigator, and Hudhud is one still picture rather
 * than the animated bird (which needs its stage). In development React Native's
 * red screen comes up over it as before: it reports an error a boundary caught
 * as a component error, which LogBox shows in full.
 */
function AppError({
  error,
  source,
  onRetry,
  onBack,
  onRestart,
}: {
  error: unknown;
  source: ErrorSource;
  onRetry: () => void;
  onBack?: () => void;
  onRestart?: () => void;
}) {
  // What this screen shows of the error: worked out again only for another error (Try again that fails anew).
  const words = useMemo(() => {
    const record = previewError(error, source);
    return record ? describeRecord(record) : '';
  }, [error, source]);
  useEffect(() => {
    // After a boundary's own componentDidCatch, which has the component stack; the same error is recorded once.
    recordError(error, source);
    SplashScreen.hideAsync().catch(() => {});
  }, [error, source]);

  return (
    <SafeAreaView style={styles.screen}>
      <Wash from={color.canvas} to={hue.coral.wash} style={styles.wash} />
      <View style={styles.body}>
        <Image source={HUDHUD_FRAMES.comfort} style={styles.bird} resizeMode="contain" accessible={false} />
        <Txt variant="display" center accessibilityRole="header">
          Something went wrong
        </Txt>
        <Txt variant="body" tone="muted" center>
          Your progress is safe on this device.
        </Txt>
        {words ? (
          <View style={styles.details}>
            <Txt variant="caption" center selectable numberOfLines={6}>
              {words}
            </Txt>
          </View>
        ) : null}
      </View>
      <View style={styles.footer}>
        <Button label="Try again" onPress={onRetry} />
        {onBack ? <Button kind="text" label="Go back" onPress={onBack} /> : null}
        {onRestart ? <Button kind="text" label="Restart app" onPress={onRestart} /> : null}
      </View>
    </SafeAreaView>
  );
}

function restart() {
  void reloadAppAsync('Restart after an error').catch(() => {});
}

/**
 * The root layout's `ErrorBoundary` export. The router wraps the root layout in
 * its own boundary and draws this in its place, so it covers the layout itself
 * and everything under it that no nearer boundary caught. Nothing of the app is
 * mounted while it shows: no providers, no navigator.
 */
export function RootError({ error, retry }: ErrorBoundaryProps) {
  return <AppError error={error} source="root" onRetry={() => void retry()} onRestart={restart} />;
}

/**
 * One screen's boundary (the root layout's `unstable_settings.screenErrorBoundary`):
 * the router draws this in place of the screen that failed, inside the
 * navigator, so the rest of the app is still there and Back still works. It
 * uses the router's imperative object, never a hook.
 */
export function ScreenError({ error, retry }: ErrorBoundaryProps) {
  let canGoBack = false;
  try {
    canGoBack = router.canGoBack();
  } catch {}
  const back = () => {
    try {
      router.back();
    } catch {}
  };
  return <AppError error={error} source="screen" onRetry={() => void retry()} onBack={canGoBack ? back : undefined} />;
}

type BoundaryState = { error: unknown; failed: boolean };

/**
 * The boundary inside the root layout, around the providers, the gate and
 * onboarding. A class, since only a class can catch a render error and be given
 * React's component stack. Try again draws its children afresh; if they fail
 * again it shows the same screen again, and nothing retries by itself.
 */
export class AppBoundary extends Component<{ children: ReactNode }, BoundaryState> {
  state: BoundaryState = { error: null, failed: false };

  static getDerivedStateFromError(error: unknown): BoundaryState {
    return { error, failed: true };
  }

  componentDidCatch(error: unknown, info: ErrorInfo) {
    recordError(error, 'app', info?.componentStack);
  }

  retry = () => this.setState({ error: null, failed: false });

  render() {
    if (this.state.failed) return <AppError error={this.state.error} source="app" onRetry={this.retry} onRestart={restart} />;
    return this.props.children;
  }
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.canvas },
  wash: { top: '50%', bottom: 0 },
  body: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: space.m, paddingHorizontal: margin.screen + space.l },
  bird: { width: 170, height: 170 },
  details: { alignSelf: 'stretch', padding: space.m, borderRadius: radius.tile, backgroundColor: color.surface, marginTop: space.s },
  footer: { paddingHorizontal: margin.screen, paddingBottom: space.s, gap: space.xs },
});
