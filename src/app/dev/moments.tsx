import { Redirect, useLocalSearchParams, useRouter } from 'expo-router';

import { BirdStage } from '@/ui/bird';
import { StreakGoal } from '@/components/streak-celebration';
import { CompletionMoment } from '@/ui/completion';
import { Button } from '@/ui/core';
import { KhatmMoment } from '@/ui/khatm-moment';
import { FreezeMoment, GoalMoment, LevelUpMoment } from '@/ui/moments';

/**
 * Development only: the celebration moments with their confetti, `/dev/moments?show=level|freeze|goal|khatm|done|day`,
 * and `show=streak-goal`, the streak goal question asked after the first streak (components/asks).
 */
export default function MomentsBench() {
  const router = useRouter();
  const { show } = useLocalSearchParams<{ show?: string }>();
  if (!__DEV__) return <Redirect href="/" />;
  const done = () => router.back();
  if (show === 'streak-goal') return <StreakGoal onDone={done} onSkip={done} />;
  if (show === 'freeze') return <FreezeMoment held={1} max={2} onDone={done} />;
  if (show === 'goal')
    return (
      <BirdStage>
        <GoalMoment titles={['Al-Mulk']} onDone={done} />
      </BirdStage>
    );
  if (show === 'done' || show === 'day')
    return (
      <BirdStage>
        <CompletionMoment
          title={show === 'day' ? 'Done for today!' : 'Recitation complete!'}
          line="At-Taghaabun to At-Tahrim"
          earned={80}
          level={{ level: 1, into: 396, needed: 500 }}
          confetti={show === 'day'}>
          <Button label="Continue" onPress={done} />
        </CompletionMoment>
      </BirdStage>
    );
  if (show === 'khatm') return <KhatmMoment count={1} earned={1800} onNext={done} onDone={done} />;
  return <LevelUpMoment level={2} needed={500} onDone={done} />;
}
