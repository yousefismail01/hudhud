import { Redirect, Stack } from 'expo-router';

/**
 * The benches under /dev exist in development only: a release bundle leaves the
 * folder out altogether (metro.config.js). Should one still be reached, every
 * one of them (also by a `hifzapp://dev/…` link) goes to Today, whatever the
 * screen itself checks.
 */
export default function DevLayout() {
  if (!__DEV__) return <Redirect href="/" />;
  return <Stack screenOptions={{ headerShown: false }} />;
}
