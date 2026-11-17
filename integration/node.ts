/**
 * The few pieces of Node the harness needs, loaded at run time and typed here:
 * the project's tsconfig carries no Node types (the app is not a Node program),
 * and lib/testing-db does the same for node:sqlite.
 */
type ChildProcess = { execFileSync(file: string, args: string[], options: { encoding: 'utf8'; stdio: ('ignore' | 'pipe')[]; maxBuffer?: number }): string };
type Crypto = {
  createHmac(algorithm: string, key: string): { update(data: string): { digest(encoding: 'base64url'): string } };
  randomUUID(): string;
  randomBytes(size: number): { toString(encoding: 'hex'): string };
};
type Fs = { appendFileSync(path: string, data: string): void };
type BufferModule = { Buffer: { from(data: string, encoding?: 'utf8'): { toString(encoding: 'base64url'): string } } };

const load = <T>(name: string) => process.getBuiltinModule(name) as T;

export const { execFileSync } = load<ChildProcess>('node:child_process');
export const { createHmac, randomUUID, randomBytes } = load<Crypto>('node:crypto');
export const { appendFileSync } = load<Fs>('node:fs');
const { Buffer } = load<BufferModule>('node:buffer');

export const base64url = (text: string): string => Buffer.from(text, 'utf8').toString('base64url');
