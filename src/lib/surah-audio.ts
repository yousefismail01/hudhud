/**
 * A surah's recitation kept on the phone, per reciter (owner's request, 2026-11-30): chosen from the mini player's
 * reciter list, the surah's one gapless file (lib/recitations: QUL's surah-by-surah recitations, 2026-12-01), or for
 * a reciter recited ayah by ayah every ayah's file (a folder per surah, counted kept once the last is in, a marker
 * written last), is fetched into the documents directory and kept, so it plays offline; the player (lib/ayah-player) plays a kept file
 * when there is one and streams otherwise. The file is downloaded beside its place and moved in once whole. The
 * request carries nothing about the reciter: a plain GET of a public file, as streaming already makes.
 */
import { Directory, File, Paths } from 'expo-file-system';
import { useSyncExternalStore } from 'react';

import { reciterOf } from './audio-reciters';
import { bytesIn } from './files';
import { recitationOf } from './recitations';

const pad = (n: number) => String(n).padStart(3, '0');

/** A reciter's folder; made only when a download needs it (asking whether a file is there never makes one). */
function folderOf(reciter: string, make = false): Directory {
  const dir = new Directory(Paths.document, 'surah-audio', reciterOf(reciter).id);
  if (make && !dir.exists) dir.create({ intermediates: true, idempotent: true });
  return dir;
}

const fileOf = (reciter: string, surah: number, make = false) => new File(folderOf(reciter, make), `${pad(surah)}.mp3`);

/** Ayah by ayah: a surah's folder, an ayah's file in it, and the marker written once every ayah is in. */
function ayahFolderOf(reciter: string, surah: number, make = false): Directory {
  const dir = new Directory(folderOf(reciter, make), pad(surah));
  if (make && !dir.exists) dir.create({ intermediates: true, idempotent: true });
  return dir;
}
const ayahFileOf = (reciter: string, surah: number, ayah: number, make = false) => new File(ayahFolderOf(reciter, surah, make), `${pad(ayah)}.mp3`);
const markerOf = (reciter: string, surah: number) => new File(ayahFolderOf(reciter, surah), 'complete');

/** Ayah by ayah: a kept ayah file's uri (`ayah` within its surah), or null to stream it. */
export function keptAyahUri(reciter: string, surah: number, ayah: number): string | null {
  try {
    const file = ayahFileOf(reciter, surah, ayah);
    return file.exists && file.size ? file.uri : null;
  } catch {
    return null;
  }
}

/** A kept surah file's uri, or null to stream it. */
export function keptSurahUri(reciter: string, surah: number): string | null {
  try {
    const file = fileOf(reciter, surah);
    return file.exists && file.size ? file.uri : null;
  } catch {
    return null;
  }
}

/** Where a surah's download stands for a reciter. */
export type SurahAudio = { state: 'none' | 'downloading' | 'kept' | 'failed' };

const jobs = new Map<string, SurahAudio>();
let version = 0;
const listeners = new Set<() => void>();
const publish = (key: string, next: SurahAudio) => {
  jobs.set(key, next);
  version++;
  listeners.forEach((l) => l());
};
const keyOf = (reciter: string, surah: number) => `${reciterOf(reciter).id}/${surah}`;

/** Whether a surah is on the phone for a reciter. */
export function surahKept(reciter: string, surah: number): boolean {
  if (keptSurahUri(reciter, surah) !== null) return true;
  try {
    return markerOf(reciter, surah).exists;
  } catch {
    return false;
  }
}

/** Files fetched at once for a surah recited ayah by ayah. */
const AT_ONCE = 4;

/** A surah's state for a reciter: a running or failed job, else kept or not. */
export function surahAudio(reciter: string, surah: number): SurahAudio {
  const job = jobs.get(keyOf(reciter, surah));
  if (job && job.state !== 'kept') return job;
  return { state: surahKept(reciter, surah) ? 'kept' : 'none' };
}

/**
 * Fetches a surah's file for a reciter (lib/recitations). Safe to call again: one run per surah and reciter.
 */
export async function downloadSurah(reciter: string, surah: number): Promise<boolean> {
  const key = keyOf(reciter, surah);
  if (jobs.get(key)?.state === 'downloading' || surahKept(reciter, surah)) return true;
  publish(key, { state: 'downloading' });
  try {
    const recitation = await recitationOf(reciter, surah);
    if (!recitation) throw new Error('no recitation');
    if (recitation.files) {
      const files = recitation.files;
      let next = 0;
      await Promise.all(
        Array.from({ length: AT_ONCE }, async () => {
          while (next < files.length) {
            const n = ++next;
            if (keptAyahUri(reciter, surah, n)) continue;
            const file = ayahFileOf(reciter, surah, n, true);
            const part = new File(file.parentDirectory, `${file.name}.part`);
            if (part.exists) part.delete();
            await File.downloadFileAsync(files[n - 1], part);
            if (file.exists) file.delete();
            part.move(file);
          }
        }),
      );
      markerOf(reciter, surah).create();
      publish(key, { state: 'kept' });
      return true;
    }
    const file = fileOf(reciter, surah, true);
    const part = new File(file.parentDirectory, `${file.name}.part`);
    if (part.exists) part.delete();
    await File.downloadFileAsync(recitation.url, part);
    if (file.exists) file.delete();
    part.move(file);
  } catch {
    publish(key, { state: 'failed' });
    return false;
  }
  publish(key, { state: 'kept' });
  return true;
}

const audioRoot = () => new Directory(Paths.document, 'surah-audio');

/** Every recitation kept on the phone, in bytes. */
export function keptAudioBytes(): number {
  return bytesIn(audioRoot());
}

/** Whether a download is running (nothing is cleared meanwhile). */
export const downloadingAudio = () => [...jobs.values()].some((j) => j.state === 'downloading');

/**
 * Removes every kept recitation (Mushaf settings, Storage): each streams again, and can be downloaded again. Refused
 * (false) while a download runs. The caller stops the recitation first.
 */
export function clearKeptAudio(): boolean {
  if (downloadingAudio()) return false;
  try {
    const root = audioRoot();
    if (root.exists) root.delete();
  } catch {
    return false;
  }
  jobs.clear();
  version++;
  listeners.forEach((l) => l());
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
