/**
 * Counts what was asserted, for the report: Jest counts tests, not `expect`s.
 * Each test's count is appended to a file in the suite's temp directory, which
 * supabase/tests/integration.sh adds up when Jest ends.
 */
import { appendFileSync } from './node';

if (!process.env.HUDHUD_IT_API) {
  throw new Error('Run the integration suite with `npm run test:integration`: it starts the database and the API these tests need.');
}

afterEach(() => {
  const work = process.env.HUDHUD_PG_WORK;
  if (work) appendFileSync(`${work}/assertions.count`, `${expect.getState().assertionCalls}\n`);
});
