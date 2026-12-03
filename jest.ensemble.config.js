/**
 * The seed ensembles (`npm run test:ensemble`, scripts/ensemble.mjs): the long simulations run with every assertion
 * soft and recorded (src/lib/testing-ensemble.ts), once per seed. Never part of `npm test` or `test:long`.
 */
const base = require('./package.json').jest;

module.exports = { ...base, setupFilesAfterEnv: [...(base.setupFilesAfterEnv ?? []), '<rootDir>/src/lib/testing-ensemble.setup.ts'], testTimeout: 3600000 };
