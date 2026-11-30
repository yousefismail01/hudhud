/**
 * Recitation in the mushaf: who recites, where each ayah's audio is, and how a queue steps (lib/ayah-player.ts
 * plays it). Audio is streamed ayah by ayah from EveryAyah's public files (everyayah.com/data/<folder>/
 * SSSAAA.mp3; owner's decision, 2026-11-30). Pure.
 */
import { ayahRef } from '@/data/quran';

export type Reciter = { id: string; name: string; note?: string };

/** EveryAyah folders (each checked to serve 067001.mp3 on 2026-11-30): 38 reciters, teaching recitations marked. */
export const RECITERS: readonly Reciter[] = [
  { id: 'Alafasy_128kbps', name: 'Mishary Alafasy' },
  { id: 'Husary_128kbps', name: 'Mahmoud Al-Husary' },
  { id: 'Husary_Muallim_128kbps', name: 'Al-Husary', note: 'Teaching, each ayah twice' },
  { id: 'Minshawy_Murattal_128kbps', name: 'Al-Minshawi' },
  { id: 'Abdul_Basit_Murattal_192kbps', name: 'Abdul Basit' },
  { id: 'Abdurrahmaan_As-Sudais_192kbps', name: 'As-Sudais' },
  { id: 'Saood_ash-Shuraym_128kbps', name: 'Ash-Shuraym' },
  { id: 'MaherAlMuaiqly128kbps', name: 'Maher Al-Muaiqly' },
  { id: 'Yasser_Ad-Dussary_128kbps', name: 'Yasser Ad-Dossari' },
  { id: 'Abu_Bakr_Ash-Shaatree_128kbps', name: 'Abu Bakr Ash-Shatri' },
  { id: 'Ghamadi_40kbps', name: 'Saad Al-Ghamdi' },
  { id: 'Ayman_Sowaid_64kbps', name: 'Ayman Suwayd', note: 'Teaching' },
  { id: 'Minshawy_Teacher_128kbps', name: 'Al-Minshawi', note: 'Teaching' },
  { id: 'Minshawy_Mujawwad_192kbps', name: 'Al-Minshawi', note: 'Mujawwad' },
  { id: 'Abdul_Basit_Mujawwad_128kbps', name: 'Abdul Basit', note: 'Mujawwad' },
  { id: 'Abdullah_Basfar_192kbps', name: 'Abdullah Basfar' },
  { id: 'Abdullaah_3awwaad_Al-Juhaynee_128kbps', name: 'Abdullah Al-Juhany' },
  { id: 'Abdullah_Matroud_128kbps', name: 'Abdullah Matroud' },
  { id: 'Ahmed_ibn_Ali_al-Ajamy_128kbps_ketaballah.net', name: 'Ahmed Al-Ajmi' },
  { id: 'Ahmed_Neana_128kbps', name: 'Ahmed Neana' },
  { id: 'Akram_AlAlaqimy_128kbps', name: 'Akram Al-Alaqimy' },
  { id: 'Ali_Jaber_64kbps', name: 'Ali Jaber' },
  { id: 'aziz_alili_128kbps', name: 'Aziz Alili' },
  { id: 'Fares_Abbad_64kbps', name: 'Fares Abbad' },
  { id: 'Hani_Rifai_192kbps', name: 'Hani Ar-Rifai' },
  { id: 'Hudhaify_128kbps', name: 'Ali Al-Hudhaify' },
  { id: 'Ibrahim_Akhdar_32kbps', name: 'Ibrahim Al-Akhdar' },
  { id: 'Khaalid_Abdullaah_al-Qahtaanee_192kbps', name: 'Khalid Al-Qahtani' },
  { id: 'Mahmoud_Ali_Al_Banna_32kbps', name: 'Mahmoud Al-Banna' },
  { id: 'Mohammad_al_Tablaway_128kbps', name: 'Muhammad At-Tablawi' },
  { id: 'Muhammad_AbdulKareem_128kbps', name: 'Muhammad Abdul Kareem' },
  { id: 'Muhammad_Ayyoub_128kbps', name: 'Muhammad Ayyub' },
  { id: 'Muhammad_Jibreel_128kbps', name: 'Muhammad Jibreel' },
  { id: 'Mustafa_Ismail_48kbps', name: 'Mustafa Ismail' },
  { id: 'Nasser_Alqatami_128kbps', name: 'Nasser Al-Qatami' },
  { id: 'Sahl_Yassin_128kbps', name: 'Sahl Yasin' },
  { id: 'Salaah_AbdulRahman_Bukhatir_128kbps', name: 'Salah Bukhatir' },
  { id: 'Yaser_Salamah_128kbps', name: 'Yasser Salamah' },
];

export const reciterOf = (id: string) => RECITERS.find((r) => r.id === id) ?? RECITERS[0];

/** An ayah's audio file for a reciter. */
export function ayahAudioUrl(reciter: string, ayah: number): string {
  const { surah, ayah: n } = ayahRef(ayah);
  return `https://everyayah.com/data/${reciterOf(reciter).id}/${String(surah.n).padStart(3, '0')}${String(n).padStart(3, '0')}.mp3`;
}

/** What is being recited: from `ayah` through `end`, each ayah `times` times; `round` counts this ayah's plays. */
export type Queue = { ayah: number; end: number; times: number; round: number };

/** The queue after the ayah being recited ends, or null when it is done. */
export function stepQueue(q: Queue): Queue | null {
  if (q.round + 1 < q.times) return { ...q, round: q.round + 1 };
  if (q.ayah >= q.end) return null;
  return { ...q, ayah: q.ayah + 1, round: 0 };
}

/** How many times each ayah is recited: the choices offered. */
export const REPEATS = [1, 3, 5, 10] as const;

/**
 * The reciter list's two sections (app/reciters.tsx): the pinned, in the reciter's order, then every other
 * reciter in the list's order. `query` keeps those whose name or note has it (any case); unknown pinned ids
 * (a reciter since removed) are dropped.
 */
export function reciterSections(pinned: readonly string[], query = ''): { pinned: Reciter[]; rest: Reciter[] } {
  const q = query.trim().toLowerCase();
  const matches = (r: Reciter) => !q || r.name.toLowerCase().includes(q) || (r.note?.toLowerCase().includes(q) ?? false);
  const byId = new Map(RECITERS.map((r) => [r.id, r]));
  const top = pinned.map((id) => byId.get(id)).filter((r): r is Reciter => !!r);
  const isPinned = new Set(top.map((r) => r.id));
  return { pinned: top.filter(matches), rest: RECITERS.filter((r) => !isPinned.has(r.id) && matches(r)) };
}

/** Pinned or unpinned: pinning adds to the end. */
export function togglePin(pinned: readonly string[], id: string): string[] {
  return pinned.includes(id) ? pinned.filter((p) => p !== id) : [...pinned, id];
}

/** The pinned order with the one at `from` moved to `to` (clamped). */
export function movePin(pinned: readonly string[], from: number, to: number): string[] {
  if (from < 0 || from >= pinned.length) return [...pinned];
  const out = [...pinned];
  const [id] = out.splice(from, 1);
  out.splice(Math.max(0, Math.min(out.length, to)), 0, id);
  return out;
}
