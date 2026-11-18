/**
 * Turns memorization data into what grows in the garden.
 *
 * Trees are juz, flowers are surahs, birds are awards and the weather is the
 * streak. Nothing ever dies: neglected things wilt until they are reviewed.
 */
import { juzPages, juzRange, pageRange, surahRange, surahs, TOTAL_JUZ } from '@/data/quran';
import { type Snapshot, summarize } from '@/lib/snapshot';

export type TreeStage = 'sapling' | 'young' | 'full';

export type GardenTree = {
  juz: number;
  stage: TreeStage;
  /** Bears gold fruit when the whole juz is held solid. */
  fruiting: boolean;
  /** Pages in this juz that are slipping. */
  wilting: number;
  /** Page-by-page strength for the list strip: 0 none, 1 weak, 2 shaky, 3 solid. */
  pages: number[];
  pagesKnown: number;
};

export type GardenFlower = { surah: number; name: string; wilting: boolean; daysAgo: number };

export type Garden = {
  /** Trees in the order the reciter memorized them. */
  trees: GardenTree[];
  flowers: GardenFlower[];
  wiltingFlowers: GardenFlower[];
};

const SLIPPING = 0.45;
const DAY_MS = 24 * 60 * 60 * 1000;

export function buildGarden(snapshot: Snapshot, direction: 'end' | 'start' | 'juz', now: number): Garden {
  const order = Array.from({ length: TOTAL_JUZ }, (_, i) => (direction !== 'start' ? TOTAL_JUZ - i : i + 1));
  const trees: GardenTree[] = [];
  for (const juz of order) {
    const summary = summarize(snapshot, juzRange(juz), now);
    if (summary.memorized === 0) continue;
    const coverage = summary.memorized / summary.total;
    let wilting = 0;
    let pagesKnown = 0;
    const pages = juzPages[juz - 1].map((page) => {
      const p = summarize(snapshot, pageRange(page), now);
      if (p.memorized === 0) return 0;
      pagesKnown++;
      if (p.strength < SLIPPING) {
        wilting++;
        return 1;
      }
      return p.strength >= 0.75 ? 3 : 2;
    });
    trees.push({
      juz,
      stage: coverage >= 1 ? 'full' : coverage >= 0.34 ? 'young' : 'sapling',
      fruiting: coverage >= 1 && summary.strength >= 0.75,
      wilting,
      pages,
      pagesKnown,
    });
  }

  const flowers: GardenFlower[] = [];
  const surahOrder = direction !== 'start' ? [...surahs].reverse() : surahs;
  for (const surah of surahOrder) {
    const summary = summarize(snapshot, surahRange(surah.n), now);
    if (summary.memorized < summary.total) continue;
    flowers.push({
      surah: surah.n,
      name: surah.en,
      wilting: summary.strength < SLIPPING,
      daysAgo: summary.oldestReviewAt ? Math.floor((now - summary.oldestReviewAt) / DAY_MS) : 0,
    });
  }

  return {
    trees,
    flowers,
    wiltingFlowers: flowers.filter((f) => f.wilting).sort((a, b) => b.daysAgo - a.daysAgo),
  };
}

/** Where trees stand, nearest first. x is the centre, y the base, h the height, in scene units. */
export const TREE_SLOTS: { x: number; y: number; h: number }[] = [
  { x: 78, y: 498, h: 158 },
  { x: 338, y: 488, h: 126 },
  { x: 150, y: 462, h: 86 },
  { x: 24, y: 468, h: 88 },
  { x: 372, y: 456, h: 80 },
  { x: 112, y: 446, h: 70 },
  { x: 64, y: 424, h: 58 },
  { x: 336, y: 402, h: 52 },
  { x: 176, y: 410, h: 50 },
  { x: 364, y: 404, h: 56 },
  { x: 128, y: 414, h: 52 },
  { x: 96, y: 418, h: 54 },
  ...[20, 300, 76, 244, 132, 356, 188, 48, 328, 104, 272, 160, 216, 380].map((x, i) => ({ x, y: 362 + (i % 3) * 4, h: 36 })),
  ...[34, 314, 90, 146].map((x) => ({ x, y: 376, h: 34 })),
];

/** Flower beds in the foreground, clear of the stream and the stepping stones. */
export const FLOWER_SPOTS: { x: number; y: number; size: number }[] = (() => {
  const spots: { x: number; y: number; size: number }[] = [];
  let seed = 7;
  const random = () => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed / 2147483648;
  };
  while (spots.length < surahs.length) {
    const x = 6 + random() * 378;
    const y = 520 + random() * 128;
    const stream = 236 - (y - 500) * 0.55;
    const stones = 196 - (y - 528) * 0.8;
    if (x > stones - 22 && x < stream + 64) continue;
    if (spots.some((s) => Math.abs(s.x - x) < 13 && Math.abs(s.y - y) < 9)) continue;
    spots.push({ x, y, size: 15 + ((y - 520) / 128) * 10 });
  }
  return spots;
})();

/** A tree's condition in words, for the list and for tapping it in the scene. */
export function treeStatus(tree: GardenTree): { text: string; warn: boolean } {
  if (tree.wilting > 0) return { text: tree.wilting === 1 ? 'A page is wilting' : 'Some pages are wilting', warn: true };
  if (tree.stage === 'full') return { text: tree.fruiting ? 'Bearing fruit' : 'Fully grown', warn: false };
  return { text: tree.stage === 'young' ? 'Growing' : 'Just planted', warn: false };
}

/** What the reciter tapped in the scene. */
export type GardenPick =
  | { kind: 'tree'; juz: number }
  | { kind: 'flower'; surah: number }
  | { kind: 'bird' }
  | { kind: 'sun' };
