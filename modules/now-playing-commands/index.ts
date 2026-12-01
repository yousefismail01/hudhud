/**
 * The lock screen's previous / next track buttons (iOS): see ios/NowPlayingCommandsModule.swift. Null where the
 * native module is not built in (Expo Go, Jest, Android, web): callers treat that as no buttons, nothing else.
 * Android has no implementation: expo-audio owns the media session there.
 */
import { type EventSubscription, NativeModule, requireOptionalNativeModule } from 'expo';

type Events = { onNext: () => void; onPrevious: () => void };

declare class NowPlayingCommandsModule extends NativeModule<Events> {
  /** Shows ⏮ ⏭ (and hides the ±seek buttons). Call after every setActiveForLockScreen / updateLockScreenMetadata. */
  enable(): void;
  /** Hides ⏮ ⏭ and drops the module's targets. */
  disable(): void;
}

export type { EventSubscription };
export default requireOptionalNativeModule<NowPlayingCommandsModule>('NowPlayingCommands');
