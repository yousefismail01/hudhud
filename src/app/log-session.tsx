import { useLocalSearchParams } from 'expo-router';

import { type LogKind, LogSession } from '@/components/log-session';
import { TOTAL_AYAHS } from '@/data/quran';

const KINDS: readonly LogKind[] = ['new', 'review', 'read'];

/**
 * "Log a session": /log-session, /log-session?task=<id> to start from one of today's tasks, or
 * /log-session?kind=review|new|read&start=<ayah>&end=<ayah> for a stretch (straight to "How did it go?"), or
 * /log-session?kind=read alone to choose what was read (the khatm's Log reading).
 */
export default function LogSessionScreen() {
  const { task, kind, start, end } = useLocalSearchParams<{ task?: string; kind?: string; start?: string; end?: string }>();
  const a = Number(start);
  const b = Number(end);
  const stretch =
    typeof kind === 'string' && (KINDS as readonly string[]).includes(kind) && Number.isInteger(a) && Number.isInteger(b) && a >= 1 && a <= b && b <= TOTAL_AYAHS
      ? { kind: kind as LogKind, range: { start: a, end: b } }
      : null;
  const opening = !stretch && kind === 'read' ? 'read' : undefined;
  return <LogSession prefill={typeof task === 'string' ? task : undefined} stretch={stretch} kind={opening} />;
}
