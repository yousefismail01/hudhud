/**
 * What build this is and what phone it runs on, for the version line, About
 * and the report email. Read once: none of it changes while the app runs.
 */
import * as Application from 'expo-application';
import Constants, { ExecutionEnvironment } from 'expo-constants';
import * as Device from 'expo-device';

import type { AppInfo, DeviceInfo } from '@/lib/support';

// In Expo Go the native version and build are Expo Go's own, so only the app config's version is ours.
const inExpoGo = Constants.executionEnvironment === ExecutionEnvironment.StoreClient;
/** Running inside Expo Go (its own Info.plist, scheme and native modules), not the app's own build. */
export const IN_EXPO_GO = inExpoGo;

export const APP: AppInfo = {
  version: (inExpoGo ? null : Application.nativeApplicationVersion) ?? Constants.expoConfig?.version ?? '1.0.0',
  build: inExpoGo ? null : Application.nativeBuildVersion,
};

export const DEVICE: DeviceInfo = {
  model: Device.modelName,
  os: Device.osName,
  osVersion: Device.osVersion,
};
