/**
 * A surah's recitation kept on the phone, per reciter (owner's request, 2026-11-30): chosen from the mini
 * player's reciter list, every ayah's file of that surah is fetched from EveryAyah (lib/audio-reciters) into
 * the documents directory and kept, so it plays offline; the player (lib/ayah-player) plays a kept file when
 * there is one and streams otherwise. Each file is downloaded beside its place and moved in once whole, and a
 * surah counts as downloaded only once every ayah is there (a marker written last). The requests carry nothing
 * about the reciter: plain GETs of public files, as streaming already makes.
 */
import { Directory, File, Paths } from 'expo-file-system';
import { useSyncExternalStore } from 'react';

import { ayahRef, surahRange, surahs } from '@/data/quran';

import { ayahAudioUrl, reciterOf } from './audio-reciters';

/** Files fetched at once for one surah. */
const AT_ONCE = 4;

const pad = (n: number) => String(n).padStart(3, '0');

/** A surah's folder for a reciter; made only when a download needs it (asking whether a file is there never makes one). */
function folderOf(reciter: string, surah: number, make = false): Directory {
  const dir = new Directory(Paths.document, 'recitations', reciterOf(reciter).id, pad(surah));
  if (make && !dir.exists) dir.create({ intermediates: true, idempotent: true });
  return dir;
}

const fileOf = (reciter: string, ayah: number, make = false) => {
  const { surah, ayah: n } = ayahRef(ayah);
  return new File(folderOf(reciter, surah.n, make), `${pad(n)}.mp3`);
};
const markerOf = (reciter: string, surah: number) => new File(folderOf(reciter, surah), 'complete');

/** A kept ayah file's uri, or null to stream it. */
export function keptAyahUri(reciter: string, ayah: number): string | null {
  try {
    const file = fileOf(reciter, ayah);
    return file.exists && file.size ? file.uri : null;
  } catch {
    return null;
  }
}

/** Where a surah's download stands for a reciter. */
export type SurahAudio = { state: 'none' | 'downloading' | 'kept' | 'failed'; have: number; total: number };

const jobs = new Map<string, SurahAudio>();
let version = 0;
const listeners = new Set<() => void>();
const publish = (key: string, next: SurahAudio) => {
  jobs.set(key, next);
  version++;
  listeners.forEach((l) => l());
};
const keyOf = (reciter: string, surah: number) => `${reciterOf(reciter).id}/${surah}`;

/** Whether a surah is wholly on the phone for a reciter. */
export function surahKept(reciter: string, surah: number): boolean {
  try {
    return markerOf(reciter, surah).exists;
  } catch {
    return false;
  }
}

/** A surah's state for a reciter: a running or failed job, else kept or not. */
export function surahAudio(reciter: string, surah: number): SurahAudio {
  const job = jobs.get(keyOf(reciter, surah));
  const total = surahs[surah - 1]?.ayahs ?? 0;
  if (job && job.state !== 'kept') return job;
  return surahKept(reciter, surah) ? { state: 'kept', have: total, total } : { state: 'none', have: 0, total };
}

/** Fetches every ayah of a surah not yet kept, AT_ONCE at a time. Safe to call again: one run per surah and reciter. */
export async function downloadSurah(reciter: string, surah: number): Promise<boolean> {
  const key = keyOf(reciter, surah);
  if (jobs.get(key)?.state === 'downloading' || surahKept(reciter, surah)) return true;
  const { start, end } = surahRange(surah);
  const total = end - start + 1;
  const missing: number[] = [];
  for (let id = start; id <= end; id++) if (!keptAyahUri(reciter, id)) missing.push(id);
  let have = total - missing.length;
  publish(key, { state: 'downloading', have, total });
  let failed = false;
  let next = 0;
  await Promise.all(
    Array.from({ length: AT_ONCE }, async () => {
      while (!failed && next < missing.length) {
        const id = missing[next++];
        try {
          const file = fileOf(reciter, id, true);
          const part = new File(file.parentDirectory, `${file.name}.part`);
          if (part.exists) part.delete();
          await File.downloadFileAsync(ayahAudioUrl(reciter, id), part);
          if (file.exists) file.delete();
          part.move(file);
          have++;
          publish(key, { state: 'downloading', have, total });
        } catch {
          failed = true;
        }
      }
    }),
  );
  if (failed) {
    publish(key, { state: 'failed', have, total });
    return false;
  }
  try {
    folderOf(reciter, surah, true);
    markerOf(reciter, surah).create();
  } catch {
    // Already there.
  }
  publish(key, { state: 'kept', have: total, total });
  return true;
}

/** Re-renders on any download's progress; read states with `surahAudio`. */
export function useSurahAudioVersion(): number {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => version,
  );
}
