import { Image, type ImageStyle, type StyleProp } from 'react-native';

/**
 * Hudhud, the app's helper: a hoopoe. The artwork is the owner's, one image per
 * pose; `fly-up` and `fly-down` are the two keyframes of a wing beat.
 */
const POSES = {
  blink: require('../../assets/mascot/hudhud-blink.png'),
  wave: require('../../assets/mascot/hudhud-wave.png'),
  think: require('../../assets/mascot/hudhud-think.png'),
  cheer: require('../../assets/mascot/hudhud-cheer.png'),
  triumph: require('../../assets/mascot/hudhud-triumph.png'),
  sleep: require('../../assets/mascot/hudhud-sleep.png'),
  'fly-up': require('../../assets/mascot/hudhud-fly-up.png'),
  'fly-down': require('../../assets/mascot/hudhud-fly-down.png'),
} as const;

export type HudhudPose = keyof typeof POSES;

/** Decorative by default: pass `label` only where the bird itself carries meaning. */
export function Hudhud({
  pose = 'wave',
  size = 96,
  label,
  style,
}: {
  pose?: HudhudPose;
  size?: number;
  label?: string;
  style?: StyleProp<ImageStyle>;
}) {
  return (
    <Image
      source={POSES[pose]}
      accessible={!!label}
      accessibilityLabel={label}
      accessibilityRole={label ? 'image' : undefined}
      style={[{ width: size, height: size }, style]}
      resizeMode="contain"
    />
  );
}
