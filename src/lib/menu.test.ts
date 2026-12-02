import { LOG_OUT_ASK } from './account';
import { applyAsk } from './memorized';
import { androidPages, type Ask, CANCEL, confirmButtons, type MenuItem, menuItems, pickedAt, sheetLayout } from './menu';
import { END_PAUSE_ASK } from './pause';
import type { Card } from './social/decode';
import { cellLine, juzActions, type KhatmCell } from './social/khatm-board';
import { ASK, REPORT_CHOICES, REPORT_LINE, REPORT_REASONS, REPORT_WORD, REPORTED, reportTitle } from './social/words';

const items = (n: number): MenuItem[] => Array.from({ length: n }, (_, i) => ({ key: `k${i}`, label: `Item ${i}`, destructive: i === 1 }));

describe('confirmations', () => {
  it('puts the one cancel word first, then the confirming button', () => {
    expect(confirmButtons({ title: 'Remove Amina?', confirm: 'Remove', destructive: true })).toEqual([
      { text: 'Cancel', style: 'cancel' },
      { text: 'Remove', style: 'destructive' },
    ]);
    expect(confirmButtons({ title: 'Unban Amina?', confirm: 'Unban' })[1]).toEqual({ text: 'Unban', style: 'default' });
  });

  // Every confirmation the app asks, with a one-word name standing in for a person's.
  const name = 'Amina';
  const asks: [string, Ask][] = [
    ['removeFriend', ASK.removeFriend(name)],
    ['block', ASK.block(name)],
    ...(['group', 'class'] as const).flatMap((kind) =>
      [
        ['leave owner', ASK.leave(kind, 'owner')],
        ['leave admin', ASK.leave(kind, 'admin')],
        ['leave member', ASK.leave(kind, 'member')],
        ['role admin', ASK.role(name, 'admin', kind)],
        ['role member', ASK.role(name, 'member', kind)],
        ['transfer', ASK.transfer(name, kind)],
        ['deleteGroup', ASK.deleteGroup(kind)],
      ].map(([what, ask]) => [`${what} (${kind})`, ask] as [string, Ask]),
    ),
    ['remove', ASK.remove(name, false)],
    ['remove and ban', ASK.remove(name, true)],
    ['unban', ASK.unban(name)],
    ['deleteAssignment class', ASK.deleteAssignment(true)],
    ['deleteAssignment one', ASK.deleteAssignment(false)],
    ['deleteCheck', ASK.deleteCheck],
    ['deleteAnnouncement', ASK.deleteAnnouncement],
    ['newCode', ASK.newCode],
    ['stopSharing', ASK.stopSharing],
    ['handBack', ASK.handBack(12)],
    ['reopen', ASK.reopen(12, name)],
    ['reopen, no name', ASK.reopen(12, null)],
    ['shareOut', ASK.shareOut],
    ['endKhatm', ASK.endKhatm],
    ['logOut', LOG_OUT_ASK],
    ['endPause', END_PAUSE_ASK],
    ['apply', applyAsk({ summary: 'Adds Juz 30', removed: [{ start: 1, end: 7 }], changed: [{ confidence: 'shaky', ranges: [{ start: 8, end: 20 }], sections: 1 }] })],
  ];
  const words = (text: string) => text.split(/\s+/).filter(Boolean).length;

  it.each(asks)('%s follows the copy rules', (_, ask) => {
    expect(words(ask.title)).toBeGreaterThanOrEqual(1);
    expect(words(ask.title)).toBeLessThanOrEqual(4);
    expect(ask.title.endsWith('?')).toBe(true);
    expect(words(ask.confirm)).toBeLessThanOrEqual(3);
    expect(ask.confirm).not.toBe(CANCEL);
    expect(ask.message ?? '').not.toContain('\n');
  });

  it('marks what deletes, removes, bans, ends or leaves as destructive', () => {
    for (const ask of [ASK.removeFriend(name), ASK.block(name), ASK.leave('group', 'member'), ASK.remove(name, true), ASK.deleteGroup('class'), ASK.deleteAnnouncement, ASK.endKhatm, END_PAUSE_ASK, LOG_OUT_ASK]) {
      expect(ask.destructive).toBe(true);
    }
    expect(ASK.unban(name).destructive).toBeFalsy();
    expect(ASK.role(name, 'admin', 'group').destructive).toBeFalsy();
    expect(applyAsk({ summary: 'Adds Juz 30', removed: [], changed: [] }).destructive).toBeFalsy();
  });

  it('names a role by the kind of place', () => {
    expect(ASK.role(name, 'admin', 'class').confirm).toBe('Make assistant');
    expect(ASK.role(name, 'admin', 'group').confirm).toBe('Make admin');
    expect(ASK.role(name, 'member', 'class').confirm).toBe('Make student');
  });

  it('says what an edit of what is memorized costs, beside its summary', () => {
    expect(applyAsk({ summary: 'Adds Juz 30', removed: [], changed: [] }).message).toBe('Adds Juz 30.');
    expect(applyAsk({ summary: 'Removes Al-Fatihah', removed: [{ start: 1, end: 7 }], changed: [] }).message).toContain('Your history stays.');
  });
});

describe('the action menu', () => {
  it('drops what does not apply', () => {
    expect(menuItems([false, null, undefined, { key: 'a', label: 'A' }]).map((i) => i.key)).toEqual(['a']);
  });

  it('ends with Cancel and marks the destructive items', () => {
    expect(sheetLayout(items(3))).toEqual({ options: ['Item 0', 'Item 1', 'Item 2', 'Cancel'], cancelButtonIndex: 3, destructiveButtonIndex: [1] });
    expect(sheetLayout([])).toEqual({ options: ['Cancel'], cancelButtonIndex: 0, destructiveButtonIndex: [] });
  });

  it('answers the item chosen, and nothing for Cancel', () => {
    const list = items(3);
    expect(pickedAt(list, 0)).toBe('k0');
    expect(pickedAt(list, 2)).toBe('k2');
    expect(pickedAt(list, 3)).toBeNull();
    expect(pickedAt(list, -1)).toBeNull();
    expect(pickedAt(list, Number.NaN)).toBeNull();
  });

  it('pages an Android menu two at a time, every item once, in order', () => {
    for (let n = 1; n <= 9; n++) {
      const pages = androidPages(items(n));
      expect(pages.flat().map((i) => i.key)).toEqual(items(n).map((i) => i.key));
      expect(pages.every((p) => p.length >= 1 && p.length <= 2)).toBe(true);
    }
    expect(androidPages(items(2))).toHaveLength(1);
    expect(androidPages(items(3)).map((p) => p.length)).toEqual([2, 1]);
  });
});

describe('reporting', () => {
  it('offers the same six reasons everywhere, all ones the server takes', () => {
    expect(REPORT_CHOICES).toEqual(['name', 'harassment', 'spam', 'impersonation', 'child_safety', 'other']);
    for (const reason of REPORT_CHOICES) {
      expect(REPORT_REASONS).toContain(reason);
      expect(REPORT_WORD[reason].length).toBeGreaterThan(0);
    }
  });

  it('heads the menu in a few words and thanks once it is sent', () => {
    expect(reportTitle('this group')).toBe('Report this group');
    expect(REPORT_LINE).toBe('Only Hudhud’s team sees this.');
    expect(REPORTED.title).toBe('Reported');
  });
});

describe('a group khatm juz menu', () => {
  const maryam: Card = { id: 'm', handle: 'maryam', displayName: 'Maryam', avatar: null } as unknown as Card;
  const cell = (state: KhatmCell['state'], mine: boolean, who: Card | null = null): KhatmCell => ({ juz: 5, state, mine, who });
  const keys = (c: KhatmCell, staff: boolean) => juzActions(c, staff).map((a) => a.key);

  it('offers only what applies', () => {
    expect(keys(cell('open', false), false)).toEqual(['claim']);
    expect(keys(cell('open', false), true)).toEqual(['claim', 'give']);
    expect(keys(cell('taken', true), false)).toEqual(['done', 'release']);
    expect(keys(cell('read', true), false)).toEqual(['undone']);
    expect(keys(cell('taken', false, maryam), true)).toEqual(['give', 'reopen']);
  });

  it('is empty for a member tapping someone else’s juz: then nothing opens', () => {
    expect(keys(cell('taken', false, maryam), false)).toEqual([]);
    expect(keys(cell('read', false, maryam), false)).toEqual([]);
    expect(keys(cell('read', false, maryam), true)).toEqual([]);
  });

  it('says who has it in one line', () => {
    expect(cellLine(cell('open', false))).toBe('The group sees who has each juz.');
    expect(cellLine(cell('taken', true))).toBe('Yours to read.');
    expect(cellLine(cell('read', false, maryam))).toBe('Maryam read this.');
    expect(cellLine(cell('taken', false))).toBe('Someone is reading this.');
  });
});
