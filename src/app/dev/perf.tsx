import { Redirect, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ScrollView, StyleSheet, Text } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { perfReciters } from '@/lib/perf-fixtures';
import { BENCHES, type Cell, formatTable, suiteCells } from '@/lib/perf-suite';
import { Button } from '@/ui/core';
import { color, margin, space } from '@/ui/tokens';
import { Txt } from '@/ui/type';

/**
 * Development only, `/dev/perf`: the performance suite (lib/perf-suite) on this
 * phone's JavaScript engine (Hermes), the same benches and fixture reciters
 * `npm run bench` times on Node. Run yields between cells so the screen stays
 * live; the table is also written to the Metro log. `?auto=1` runs it on open.
 * A development bundle is slower than a release one (no minification, dev checks).
 */
export default function PerfRoute() {
  const { auto } = useLocalSearchParams<{ auto?: string }>();
  return <PerfBench auto={!!auto} />;
}

export function PerfBench({ auto }: { auto: boolean }) {
  const [cells, setCells] = useState<Cell[]>([]);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const started = useRef(false);

  const run = () => {
    if (busy) return;
    setBusy(true);
    setCells([]);
    setNote('Building fixtures…');
    // After a frame, so the button shows busy before the work starts.
    setTimeout(() => {
      const t0 = performance.now();
      const reciters = perfReciters();
      setNote(`Fixtures in ${(performance.now() - t0).toFixed(0)} ms. Timing…`);
      const steps = suiteCells(reciters, { clock: () => performance.now(), cellMs: 150, minRuns: 3, maxRuns: 15 });
      const done: Cell[] = [];
      const next = () => {
        const step = steps.next();
        if (step.done) {
          const table = formatTable(done);
          console.log(`[perf] Hermes ${__DEV__ ? 'dev' : 'release'} bundle\n${table}\n[perf] end`);
          setNote(`Done in ${((performance.now() - t0) / 1000).toFixed(1)} s.`);
          setBusy(false);
          return;
        }
        done.push(step.value);
        setCells([...done]);
        setTimeout(next, 0);
      };
      next();
    }, 50);
  };

  useEffect(() => {
    if (!__DEV__ || !auto || started.current) return;
    started.current = true;
    run();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auto]);

  if (!__DEV__) return <Redirect href="/" />;
  return (
    <SafeAreaView style={styles.screen}>
      <ScrollView contentContainerStyle={styles.body}>
        <Txt variant="title">Performance</Txt>
        <Txt variant="body" tone="muted">
          {note || `${BENCHES.length} benches × 5 reciters, median ms a call.`}
        </Txt>
        <Button label="Run" busy={busy} onPress={run} />
        <ScrollView horizontal>
          <Text style={styles.table} selectable>
            {cells.length ? formatTable(cells) : ''}
          </Text>
        </ScrollView>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.canvas },
  body: { gap: space.m, paddingHorizontal: margin.screen, paddingVertical: space.xl },
  table: { fontFamily: 'Menlo', fontSize: 10, color: color.text },
});
