import { useLocalSearchParams } from 'expo-router';

import { LogSession } from '@/components/log-session';

/** "Log a session": /log-session, or /log-session?task=<id> to start from one of today's tasks. */
export default function LogSessionScreen() {
  const { task } = useLocalSearchParams<{ task?: string }>();
  return <LogSession prefill={typeof task === 'string' ? task : undefined} />;
}
