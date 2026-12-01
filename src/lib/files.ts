/**
 * Sizes of what the app keeps in its documents directory (Mushaf settings, Storage): recitations
 * (lib/surah-audio) and page fonts (lib/qcf-fonts).
 */
import { Directory } from 'expo-file-system';

/** The bytes in a folder and every folder in it (a file whose size cannot be read counts as none). */
export function bytesIn(dir: Directory): number {
  let total = 0;
  try {
    if (!dir.exists) return 0;
    for (const item of dir.list()) total += item instanceof Directory ? bytesIn(item) : (item.size ?? 0);
  } catch {
    // Unreadable: counted as far as it went.
  }
  return total;
}

/** "312 MB", "4.2 MB", "860 KB". */
export function sizeWords(bytes: number): string {
  if (bytes < 1e6) return `${Math.max(0, Math.round(bytes / 1e3))} KB`;
  const mb = bytes / 1e6;
  return mb < 10 ? `${mb.toFixed(1)} MB` : `${Math.round(mb)} MB`;
}
