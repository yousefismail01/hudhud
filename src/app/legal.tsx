import { Redirect } from 'expo-router';

/** Legal's links (Privacy, Terms) live in About; an old `/legal` link lands there. */
export default function LegalScreen() {
  return <Redirect href="/about" />;
}
