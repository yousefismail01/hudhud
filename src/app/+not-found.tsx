import { Redirect } from 'expo-router';

/** A link to a screen that does not exist opens Today, not the router's own "Unmatched Route" page. */
export default function NotFound() {
  return <Redirect href="/" />;
}
