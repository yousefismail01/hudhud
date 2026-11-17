// https://docs.expo.dev/guides/using-eslint/
const { defineConfig } = require('eslint/config');
const expoConfig = require('eslint-config-expo/flat');

module.exports = defineConfig([
  expoConfig,
  {
    // images/ is the owner's inbox of original artwork and kits; the app uses the processed copies in assets/.
    // The Edge Functions' Deno entry files import by `npm:` specifier; their logic (_shared/apple.ts, reports.ts) is linted.
    ignores: ['dist/*', 'images/*', '.claude/*', 'supabase/functions/*/index.ts', 'supabase/functions/_shared/deno.ts'],
  },
  {
    // A double tap must not open a screen twice: the app's router (lib/router) guards push, navigate and replace.
    files: ['src/**/*.{ts,tsx}'],
    ignores: ['src/lib/router.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        { paths: [{ name: 'expo-router', importNames: ['router'], message: "Import router from '@/lib/router' (it guards against a double tap)." }] },
      ],
    },
  },
]);
