import { Redirect, useLocalSearchParams } from 'expo-router';

/** Friends moved into the Community tab; old links to /friends land there. */
export default function FriendsRedirect() {
  const { preview } = useLocalSearchParams<{ preview?: string }>();
  return <Redirect href={{ pathname: '/community', params: typeof preview === 'string' ? { preview } : {} }} />;
}
