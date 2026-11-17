/**
 * The integration suite (integration/*.test.ts): the app's client code against
 * the real SQL through a real PostgREST. Run it with `npm run test:integration`
 * (supabase/tests/integration.sh starts and stops the database and the API);
 * it is not part of `npm test`, which needs neither.
 *
 * Plain Node, not the jest-expo preset: that preset replaces `fetch` with
 * Expo's, which has no network under Jest. Everything driven here is the pure
 * code in src/lib, so nothing from React Native is needed; the same Babel
 * preset compiles it.
 */
module.exports = {
  testEnvironment: 'node',
  transform: { '\\.[jt]sx?$': ['babel-jest', { presets: ['babel-preset-expo'], babelrc: false, configFile: false }] },
  moduleNameMapper: { '^@/(.*)$': '<rootDir>/src/$1' },
  testMatch: ['<rootDir>/integration/**/*.test.ts'],
  setupFilesAfterEnv: ['<rootDir>/integration/setup.ts'],
  testTimeout: 60000,
};
