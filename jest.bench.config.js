/**
 * The performance bench (`npm run bench`): src/**\/*.bench.ts, the suite of
 * lib/perf-suite timed on Node and checked against its budgets. Not part of
 * `npm test` (whose testMatch is *.test.ts only), since timings vary by machine.
 */
const base = require('./package.json').jest;

module.exports = { ...base, testMatch: ['<rootDir>/src/**/*.bench.ts', '<rootDir>/src/**/*.bench.tsx'], testTimeout: 600000 };
