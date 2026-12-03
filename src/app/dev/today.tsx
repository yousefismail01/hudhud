import { Link, Redirect, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { LogSession } from '@/components/log-session';
import { TodayScreen } from '@/components/today';
import { TODAY_STATES, todayFixture, todayNote, type TodayOptions, type TodayState } from '@/components/today-fixtures';
import type { Task } from '@/lib/plan';
import { benchStore } from '@/lib/bench-store';
import { type Store, StoreFixture, useStore } from '@/state/store';
import { FloatingBar } from '@/ui/tab-bar';
import { color, margin, space } from '@/ui/tokens';
import { Txt } from '@/ui/type';

const TABS = { index: 0, routes: ['index', 'journey', 'community', 'you'].map((name) => ({ name, key: name })) };

/**
 * Development only: the real Today screen in every state it can be in, over fixtures
 * (components/today-fixtures), with the tab pill drawn where the tabs put it.
 * `/dev/today` lists the states; `/dev/today?state=finished&top=busy&away=review`
 * opens one (`expand`: `summary` or `completed`, the folded part to open; `open`: a task's id to open in its sheet, or `memorize` for the Memorize now sheet, or `log`
 * for the Log a session screen over the same day; `top`: `busy` or `zero`; `away`: `plain`, `review`, `week` or `month`;
 * `below=1`: scrolled to what is under the first screen; `below=<points>`: scrolled that far).
 * Skip and Undo work, on the fixture only: nothing is saved.
 *
 * For screenshots by script, `/dev/today?remote=8123` follows `http://127.0.0.1:8123/state.json`
 * (`{ "state": "finished", "expand": "summary", "top": "busy", "away": "review" }`), read twice a second, so a
 * simulator shows state after state without a link being opened for each.
 */
export default function TodayBench() {
  const params = useLocalSearchParams<Asked & { remote?: string }>();
  const followed = useRemote(__DEV__ ? params.remote : undefined);
  if (!__DEV__) return <Redirect href="/" />;
  const { state, open, top, away, below, expand } = params.remote ? (followed ?? {}) : params;
  const known = TODAY_STATES.find((name) => name === state);
  if (!known) return <Index />;
  const options: TodayOptions = { top: top === 'busy' || top === 'zero' ? top : undefined, away: away === 'plain' || away === 'review' || away === 'week' || away === 'month' ? away : undefined };
  return <Preview key={`${known}-${open}-${top}-${away}-${below}-${expand}`} state={known} open={open} below={below === '1' ? true : below && Number(below) > 0 ? Number(below) : false} expand={expand} options={options} />;
}

type Asked = { state?: string; open?: string; top?: string; away?: string; below?: string; expand?: string };

/** What the script's file asks for now; null until it has been read. */
function useRemote(port: string | undefined): Asked | null {
  const [asked, setAsked] = useState<Asked | null>(null);
  const [seen, setSeen] = useState('');
  useEffect(() => {
    if (!port) return;
    let on = true;
    const read = async () => {
      try {
        const text = await (await fetch(`http://127.0.0.1:${Number(port)}/state.json?${Date.now()}`)).text();
        if (!on || text === seen) return;
        const value = JSON.parse(text) as Record<string, unknown>;
        const word = (v: unknown) => (typeof v === 'string' || typeof v === 'number' ? String(v) : undefined);
        setSeen(text);
        setAsked({ state: word(value.state), open: word(value.open), top: word(value.top), away: word(value.away), below: word(value.below), expand: word(value.expand) });
      } catch {
        // No file yet, or half written: the next read has it.
      }
    };
    const timer = setInterval(() => void read(), 500);
    void read();
    return () => {
      on = false;
      clearInterval(timer);
    };
  }, [port, seen]);
  return asked;
}

function Preview({ state, open, below, expand, options }: { state: TodayState; open?: string; below: boolean | number; expand?: string; options: TodayOptions }) {
  const real = useStore();
  const [now] = useState(() => Date.now());
  const fixture = useMemo(() => todayFixture(state, now, real, options), [state, now, real, options]);
  // Skips made on the bench: kept here, never in the store.
  const [moved, setMoved] = useState<{ plan: Task[]; skipped: Task[] } | null>(null);
  const plan = moved?.plan ?? fixture.values.plan ?? [];
  const skippedToday = moved?.skipped ?? fixture.values.skippedToday ?? [];
  const value: Store = {
    ...benchStore(real),
    ...fixture.values,
    plan,
    skippedToday,
    skipTask: async (id) => {
      const task = plan.find((t) => t.id === id && !t.done);
      if (!task) return false;
      setMoved({ plan: plan.filter((t) => t !== task), skipped: [...skippedToday, task] });
      return true;
    },
    undoSkip: async (id) => {
      const task = skippedToday.find((t) => t.id === id);
      if (!task) return false;
      setMoved({ plan: [task, ...plan], skipped: skippedToday.filter((t) => t !== task) });
      return true;
    },
    skipMissesDay: () => false,
    updateSettings: async () => {},
    doMore: async () => null,
    markFreezeSeen: async () => {},
    answerHeartSuggestion: async () => {},
    dismissGuidance: async () => {},
    dismissPaceHint: async () => {},
    setFocus: async () => {},
    markAsked: async () => real.asks,
    setTodayOnly: async () => false,
    clearTodayOnly: async () => false,
    markByHeart: async () => false,
    logSession: async () => ({ ok: false, message: 'Not saved on the bench.' }),
  };
  return (
    <StoreFixture value={value}>
      {open === 'log' ? (
        <LogSession prefill={plan.find((t) => !t.done)?.id} onDone={() => {}} />
      ) : (
        <>
          <TodayScreen preview={{ open, skipped: fixture.skipped, below, expand, late: fixture.late }} />
          <FloatingBar state={TABS as never} navigateToTab={() => {}} emitter={{ emit: () => ({ defaultPrevented: false }) } as never} />
        </>
      )}
    </StoreFixture>
  );
}

function Index() {
  return (
    <SafeAreaView style={styles.screen}>
      <ScrollView contentContainerStyle={styles.list}>
        <Txt variant="title">Today, every state</Txt>
        <Txt variant="caption">Add &expand=summary|completed, &open=old|new|memorize|log|minutes, &top=busy|zero, &away=plain|review|week|month, &below=1 or a number of points.</Txt>
        {TODAY_STATES.map((name) => (
          <Link key={name} href={{ pathname: '/dev/today', params: { state: name } }} accessibilityRole="button">
            <View style={styles.row}>
              <Txt variant="label">{name}</Txt>
              <Txt variant="caption">{todayNote(name)}</Txt>
            </View>
          </Link>
        ))}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.canvas },
  list: { padding: margin.screen, gap: space.m },
  row: { gap: 2 },
});
