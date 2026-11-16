/**
 * One-at-a-time jobs, in the order they were asked for. The store runs every
 * action that changes the plan or the agenda through one of these, so each job
 * reads the `latest*` refs only once the job before it has written and
 * published: a skip and a recitation started together can never each build on
 * the state from before the other.
 *
 * A job that fails rejects its own promise and nothing else; the next job runs
 * as if it had not been asked for.
 */
export type Queue = <T>(job: () => Promise<T>) => Promise<T>;

export function serialQueue(): Queue {
  let tail: Promise<unknown> = Promise.resolve();
  return <T>(job: () => Promise<T>): Promise<T> => {
    const result = tail.then(job);
    tail = result.catch(() => {});
    return result;
  };
}
