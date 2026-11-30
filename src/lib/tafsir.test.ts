import { TAFSIRS, tafsirOf } from '@/lib/tafsir';

const fs = jest.requireActual<{ statSync: (path: string) => { size: number } }>('fs');

describe('tafsir', () => {
  test('each is bundled, and its size is the built file’s (scripts/build-tafsir.py)', () => {
    for (const t of TAFSIRS) expect(fs.statSync(`${process.cwd()}/assets/tafsir/${t.id}.db`).size).toBe(t.bytes);
    expect(tafsirOf('unknown').id).toBe('ibn-kathir-en');
  });
});
