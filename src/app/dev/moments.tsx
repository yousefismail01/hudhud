import { Redirect, useLocalSearchParams, useRouter } from 'expo-router';

import { KhatmMoment } from '@/ui/khatm-moment';
import { FreezeMoment, LevelUpMoment } from '@/ui/moments';

/** Development only: the celebration moments with their confetti, `/dev/moments?show=level|freeze|khatm`. */
export default function MomentsBench() {
  const router = useRouter();
  const { show } = useLocalSearchParams<{ show?: string }>();
  if (!__DEV__) return <Redirect href="/" />;
  const done = () => router.back();
  if (show === 'freeze') return <FreezeMoment held={1} max={2} onDone={done} />;
  if (show === 'khatm') return <KhatmMoment count={1} earned={1800} onNext={done} onDone={done} />;
  return <LevelUpMoment level={2} needed={500} onDone={done} />;
}
