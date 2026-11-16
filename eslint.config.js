// https://docs.expo.dev/guides/using-eslint/
const { defineConfig } = require('eslint/config');
const expoConfig = require('eslint-config-expo/flat');

module.exports = defineConfig([
  expoConfig,
  {
    // images/ is the owner's inbox of original artwork and kits; the app uses the processed copies in assets/.
    ignores: ['dist/*', 'images/*', '.claude/*'],
  },
]);
