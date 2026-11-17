#!/usr/bin/env node
/**
 * Raises the app's user-facing version (the one the App Store and TestFlight show, `expo.version`)
 * in app.json, package.json and package-lock.json together, and prints the new version.
 *
 *   node scripts/bump-version.mjs            # 1.0.0 → 1.0.1
 *   node scripts/bump-version.mjs minor      # 1.0.3 → 1.1.0
 *   node scripts/bump-version.mjs major      # 1.4.2 → 2.0.0
 *   node scripts/bump-version.mjs 1.2.0      # set exactly (must be higher)
 *
 * The build number is not touched here: EAS keeps it remotely and raises it on every production
 * build (eas.json: `appVersionSource: "remote"`, `autoIncrement: true`), so it is always unique.
 * EAS cannot raise this version by itself with a remote source (Expo docs, "App version management").
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const SEMVER = /^(\d+)\.(\d+)\.(\d+)$/;

const parse = (v) => {
  const m = SEMVER.exec(v);
  if (!m) throw new Error(`Not a version: ${v}`);
  return m.slice(1).map(Number);
};
const higher = (a, b) => {
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] > b[i];
  return false;
};

export function nextVersion(current, how = 'patch') {
  const [major, minor, patch] = parse(current);
  if (how === 'patch') return `${major}.${minor}.${patch + 1}`;
  if (how === 'minor') return `${major}.${minor + 1}.0`;
  if (how === 'major') return `${major + 1}.0.0`;
  if (!higher(parse(how), [major, minor, patch])) throw new Error(`${how} is not higher than ${current}`);
  return how;
}

const read = (file) => {
  const text = readFileSync(join(root, file), 'utf8');
  return { text, json: JSON.parse(text), indent: /^\{\n( +)/.exec(text)?.[1].length ?? 2 };
};
const write = (file, { json, indent, text }) => writeFileSync(join(root, file), JSON.stringify(json, null, indent) + (text.endsWith('\n') ? '\n' : ''));

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const app = read('app.json');
  const current = app.json.expo.version;
  const next = nextVersion(current, process.argv[2] ?? 'patch');
  app.json.expo.version = next;
  write('app.json', app);

  const pkg = read('package.json');
  pkg.json.version = next;
  write('package.json', pkg);

  const lock = read('package-lock.json');
  lock.json.version = next;
  if (lock.json.packages?.['']) lock.json.packages[''].version = next;
  write('package-lock.json', lock);

  process.stdout.write(`${current} → ${next}\n`);
}
