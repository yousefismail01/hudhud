import { Tabs } from 'expo-router/js-tabs';

import { FloatingBar } from '@/ui/tab-bar';
import { color } from '@/ui/tokens';

export default function TabsLayout() {
  return (
    <Tabs
      tabBar={(props) => <FloatingBar {...props} />}
      screenOptions={{ headerShown: false, animation: 'fade', sceneStyle: { backgroundColor: color.canvas } }}>
      <Tabs.Screen name="index" />
      <Tabs.Screen name="journey" />
      <Tabs.Screen name="community" />
      <Tabs.Screen name="you" />
    </Tabs>
  );
}

