/**
 * Friends: found by handle or by code, asked, answered, removed, blocked; the
 * limits; and the board a list of friends becomes.
 */
import * as api from '@/lib/social/api';
import { ranked } from '@/lib/social/decode';
import { CODE_ALPHABET, LIMITS, SHOW_ALL, withShow } from '@/lib/social/types';

import { admin, ok, people, person, serverDay } from './harness';
import { befriend, inWeek, phoneToday, share, shareAll, upload, weekOf } from './scene';

const card = (p: { id: string; name: string; profile: { handle: string; avatar: number } }) => ({ id: p.id, displayName: p.name, handle: p.profile.handle, avatar: p.profile.avatar });

describe('finding someone by handle', () => {
  it('finds a card and how the two stand; oneself and no one say so', async () => {
    const [a, b] = await people('Finder', 'Found');
    expect(ok(await api.findProfile(a.social, b.profile.handle))).toEqual({ status: 'ok', profile: card(b), relation: 'none' });
    // As typed: an @, capitals, a space.
    expect(ok(await api.findProfile(a.social, ` @${b.profile.handle.toUpperCase()} `))).toMatchObject({ status: 'ok' });
    expect(ok(await api.findProfile(a.social, a.profile.handle))).toEqual({ status: 'me' });
    expect(ok(await api.findProfile(a.social, 'nobody_by_this_name'))).toEqual({ status: 'none' });
    expect(ok(await api.findProfile(a.social, ''))).toEqual({ status: 'none' });
  });

  it('thirty lookups an hour, then “limited”', async () => {
    const [a, b] = await people('Looker', 'Looked For');
    admin(`insert into public.rate_events (user_id, action) select '${a.id}', 'find' from generate_series(1, ${LIMITS.lookupsPerHour - 1})`);
    expect(ok(await api.findProfile(a.social, b.profile.handle)).status).toBe('ok');
    expect(ok(await api.findProfile(a.social, b.profile.handle))).toEqual({ status: 'limited' });
    // An hour on, it answers again.
    admin(`update public.rate_events set at = at - interval '61 minutes' where user_id = '${a.id}'`);
    expect(ok(await api.findProfile(a.social, b.profile.handle)).status).toBe('ok');
  });
});

describe('a request', () => {
  it('needs sharing on, on both sides of a yes', async () => {
    const [a, b] = await people('Not Sharing', 'Sharing');
    await share(b);
    expect(ok(await api.sendFriendRequest(a.social, b.id))).toBe('sharing_off');
    expect(ok(await api.sendFriendRequest(b.social, a.id))).toBe('sent');
    expect(ok(await api.respondFriendRequest(a.social, b.id, true))).toBe('sharing_off');
    // The request is still there once they turn sharing on.
    await share(a);
    expect(ok(await api.respondFriendRequest(a.social, b.id, true))).toBe('accepted');
  });

  it('is seen by both, can be withdrawn, declined or accepted', async () => {
    const [a, b] = await people('Asker', 'Asked');
    await shareAll(a, b);
    expect(ok(await api.sendFriendRequest(a.social, b.id))).toBe('sent');
    expect(ok(await api.sendFriendRequest(a.social, b.id))).toBe('pending');
    const day = serverDay();
    expect(ok(await api.friendsView(a.social))).toMatchObject({ friends: [], incoming: [], outgoing: [{ profile: card(b), day }] });
    expect(ok(await api.friendsView(b.social))).toMatchObject({ friends: [], incoming: [{ profile: card(a), day }], outgoing: [] });
    expect(ok(await api.findProfile(a.social, b.profile.handle))).toMatchObject({ relation: 'sent' });
    expect(ok(await api.findProfile(b.social, a.profile.handle))).toMatchObject({ relation: 'received' });

    // Withdrawn.
    expect(ok(await api.cancelFriendRequest(a.social, b.id))).toBe('ok');
    expect(ok(await api.friendsView(b.social)).incoming).toEqual([]);
    expect(ok(await api.respondFriendRequest(b.social, a.id, true))).toBe('none');

    // Declined: gone for both, and nobody is told.
    expect(ok(await api.sendFriendRequest(a.social, b.id))).toBe('sent');
    expect(ok(await api.respondFriendRequest(b.social, a.id, false))).toBe('declined');
    expect(ok(await api.friendsView(a.social)).outgoing).toEqual([]);
    expect(ok(await api.findProfile(a.social, b.profile.handle))).toMatchObject({ relation: 'none' });

    // Accepted.
    expect(ok(await api.sendFriendRequest(a.social, b.id))).toBe('sent');
    expect(ok(await api.respondFriendRequest(b.social, a.id, true))).toBe('accepted');
    const mine = ok(await api.friendsView(a.social));
    expect(mine.friends).toHaveLength(1);
    expect(mine.friends[0]).toMatchObject({ profile: card(b), since: day });
    expect(mine.outgoing).toEqual([]);
    expect(ok(await api.friendsView(b.social)).friends[0].profile).toEqual(card(a));
    expect(ok(await api.findProfile(a.social, b.profile.handle))).toMatchObject({ relation: 'friend' });
    expect(ok(await api.sendFriendRequest(a.social, b.id))).toBe('friends');
  });

  it('asking someone who already asked you is a yes', async () => {
    const [a, b] = await people('First To Ask', 'Second To Ask');
    await shareAll(a, b);
    expect(ok(await api.sendFriendRequest(a.social, b.id))).toBe('sent');
    expect(ok(await api.sendFriendRequest(b.social, a.id))).toBe('accepted');
    expect(ok(await api.friendsView(a.social))).toMatchObject({ friends: [{ profile: card(b) }], incoming: [], outgoing: [] });
  });

  it('to oneself, to no one, or to an id that is not one is “unavailable” or a plain failure', async () => {
    const a = await person('Odd Requests');
    await share(a);
    expect(ok(await api.sendFriendRequest(a.social, a.id))).toBe('unavailable');
    expect(ok(await api.sendFriendRequest(a.social, '00000000-0000-4000-8000-00000000dead'))).toBe('unavailable');
    expect((await api.sendFriendRequest(a.social, 'not-an-id')).ok).toBe(false);
  });

  it('twenty a day, then “limited”', async () => {
    const [a, b, c] = await people('Eager', 'Twentieth', 'Twenty First');
    await share(a);
    admin(`insert into public.rate_events (user_id, action) select '${a.id}', 'request' from generate_series(1, ${LIMITS.requestsPerDay - 1})`);
    expect(ok(await api.sendFriendRequest(a.social, b.id))).toBe('sent');
    expect(ok(await api.sendFriendRequest(a.social, c.id))).toBe('limited');
  });

  it('two hundred friends, then “full” for either side', async () => {
    const [popular, late] = await people('Popular', 'Latecomer');
    await shareAll(popular, late);
    admin(`with made as (insert into auth.users (id) select gen_random_uuid() from generate_series(1, ${LIMITS.friends}) returning id)
           insert into public.friendships (low, high) select least(id, '${popular.id}'), greatest(id, '${popular.id}') from made`);
    expect(ok(await api.friendsView(popular.social)).friends).toHaveLength(LIMITS.friends);
    expect(ok(await api.sendFriendRequest(late.social, popular.id))).toBe('full');
    expect(ok(await api.sendFriendRequest(popular.social, late.id))).toBe('full');
  });
});

describe('the add-me code', () => {
  it('is made once, sends a request when someone enters it, and stops working when replaced', async () => {
    const [a, b, c] = await people('Code Owner', 'Code Friend', 'Late Code Friend');
    await shareAll(a, b, c);
    const code = ok(await api.myFriendCode(a.social));
    expect(code).toHaveLength(LIMITS.friendCodeLength);
    expect([...code].every((ch) => CODE_ALPHABET.includes(ch))).toBe(true);
    expect(ok(await api.myFriendCode(a.social))).toBe(code);

    // As a person types it: lower case, a dash, spaces.
    const typed = ` ${code.slice(0, 5).toLowerCase()}-${code.slice(5).toLowerCase()} `;
    expect(ok(await api.redeemFriendCode(b.social, typed))).toEqual({ status: 'sent', profile: card(a) });
    expect(ok(await api.redeemFriendCode(b.social, code))).toEqual({ status: 'pending', profile: card(a) });
    expect(ok(await api.redeemFriendCode(a.social, code))).toEqual({ status: 'me', profile: null });
    expect(ok(await api.respondFriendRequest(a.social, b.id, true))).toBe('accepted');
    expect(ok(await api.redeemFriendCode(b.social, code))).toEqual({ status: 'friends', profile: card(a) });

    const next = ok(await api.myFriendCode(a.social, true));
    expect(next).not.toBe(code);
    expect(ok(await api.myFriendCode(a.social))).toBe(next);
    expect(ok(await api.redeemFriendCode(c.social, code))).toEqual({ status: 'not_found', profile: null });
    expect(ok(await api.redeemFriendCode(c.social, next))).toEqual({ status: 'sent', profile: card(a) });
  });

  it('needs sharing, and ten wrong codes an hour is the end of guessing', async () => {
    const [a, guesser] = await people('Guessed At', 'Guesser');
    await share(a);
    const code = ok(await api.myFriendCode(a.social));
    expect(ok(await api.redeemFriendCode(guesser.social, code))).toEqual({ status: 'sharing_off', profile: null });
    await share(guesser);
    for (let i = 0; i < LIMITS.wrongCodesPerHour; i++) {
      expect(ok(await api.redeemFriendCode(guesser.social, `WRONG${String(i).padStart(5, 'A')}`)).status).toBe('not_found');
    }
    // Even the right code now, and a group's code: the guard is shared.
    expect(ok(await api.redeemFriendCode(guesser.social, code)).status).toBe('limited');
    expect(ok(await api.joinGroup(guesser.social, 'ABCDEFGH')).status).toBe('limited');
  });
});

describe('removing and blocking', () => {
  it('removing ends it for both, quietly', async () => {
    const [a, b] = await people('Remover', 'Removed');
    await shareAll(a, b);
    await befriend(a, b);
    expect(ok(await api.removeFriend(a.social, b.id))).toBe('ok');
    expect(ok(await api.friendsView(a.social)).friends).toEqual([]);
    expect(ok(await api.friendsView(b.social)).friends).toEqual([]);
    // They may ask again.
    expect(ok(await api.sendFriendRequest(b.social, a.id))).toBe('sent');
  });

  it('blocking ends the friendship and every road between the two, until unblocked', async () => {
    const [a, b] = await people('Blocker', 'Blocked');
    await shareAll(a, b);
    await befriend(a, b);
    const code = ok(await api.myFriendCode(a.social));
    expect(ok(await api.blockUser(a.social, b.id))).toBe('ok');
    expect(ok(await api.blockUser(a.social, b.id))).toBe('ok');

    const mine = ok(await api.friendsView(a.social));
    expect(mine.friends).toEqual([]);
    expect(mine.blocked).toEqual([card(b)]);
    const theirs = ok(await api.friendsView(b.social));
    expect(theirs.friends).toEqual([]);
    // The blocked person is not told: their list of blocked people is their own.
    expect(theirs.blocked).toEqual([]);

    expect(ok(await api.findProfile(b.social, a.profile.handle))).toEqual({ status: 'none' });
    expect(ok(await api.findProfile(a.social, b.profile.handle))).toEqual({ status: 'none' });
    expect(ok(await api.sendFriendRequest(b.social, a.id))).toBe('unavailable');
    expect(ok(await api.sendFriendRequest(a.social, b.id))).toBe('unavailable');
    expect(ok(await api.redeemFriendCode(b.social, code))).toEqual({ status: 'not_found', profile: null });

    expect(ok(await api.unblockUser(a.social, b.id))).toBe('ok');
    expect(ok(await api.friendsView(a.social)).blocked).toEqual([]);
    expect(ok(await api.findProfile(b.social, a.profile.handle))).toMatchObject({ status: 'ok', relation: 'none' });
    // Unblocking does not bring the friendship back.
    expect(ok(await api.friendsView(a.social)).friends).toEqual([]);
  });

  it('a pending request is cleared by a block, and oneself or no one cannot be blocked', async () => {
    const [a, b] = await people('Pestered', 'Pest');
    await shareAll(a, b);
    expect(ok(await api.sendFriendRequest(b.social, a.id))).toBe('sent');
    expect(ok(await api.blockUser(a.social, b.id))).toBe('ok');
    expect(ok(await api.friendsView(a.social)).incoming).toEqual([]);
    expect(ok(await api.friendsView(b.social)).outgoing).toEqual([]);
    expect(ok(await api.blockUser(a.social, a.id))).toBe('unavailable');
    expect(ok(await api.blockUser(a.social, '00000000-0000-4000-8000-00000000dead'))).toBe('unavailable');
  });
});

describe('the board among friends', () => {
  it('ranks by each figure, leaves out what a friend hides, and counts oneself', async () => {
    const [me, high, low, hidden, silent] = await people('Board Me', 'Board High', 'Board Low', 'Board Hidden', 'Board Silent');
    await shareAll(me, high, low, hidden, silent);
    for (const other of [high, low, hidden, silent]) await befriend(me, other);
    await upload(me, { recited: [50, 50], streak: 4 });
    await upload(high, { recited: [300, 200], streak: 12 });
    await upload(low, { recited: [10], streak: 1 });
    await upload(hidden, { recited: [900, 900], streak: 99 });
    // Hides noor and streak from friends; `silent` shares and has uploaded nothing.
    await share(hidden, { friends: withShow(withShow(SHOW_ALL, 'noor', false), 'streak', false) });

    const board = async (kind: Parameters<typeof api.friendsView>[1]) => {
      const view = ok(await api.friendsView(me.social, kind, phoneToday()));
      expect(view.board).toBe(kind);
      const rows = ranked([{ name: 'me', metric: view.me }, ...view.friends.map((f) => ({ name: f.profile.displayName, metric: f.metric }))]);
      // Ties come in no promised order: by name, so the lists below are stable.
      return rows.sort((a, b) => (a.rank ?? 99) - (b.rank ?? 99) || a.name.localeCompare(b.name)).map((r) => `${r.rank ?? '-'} ${r.name} ${r.metric ?? 'hidden'}`);
    };

    // This week is Monday to Sunday, the viewer's: yesterday counts unless today is a Monday.
    expect(await board('noor_week')).toEqual([`1 Board High ${weekOf([300, 200])}`, `2 me ${weekOf([50, 50])}`, '3 Board Low 10', '4 Board Silent 0', '- Board Hidden hidden']);
    expect(await board('streak')).toEqual(['1 Board High 12', '2 me 4', '3 Board Low 1', '- Board Hidden hidden', '- Board Silent hidden']);
    expect(await board('days_week')).toEqual(
      inWeek(1)
        ? ['1 Board High 2', '1 me 2', '3 Board Low 1', '4 Board Silent 0', '- Board Hidden hidden']
        : ['1 Board High 1', '1 Board Low 1', '1 me 1', '4 Board Silent 0', '- Board Hidden hidden'],
    );
    expect(await board('sections_month')).toEqual(['1 Board Hidden 0', '1 Board High 0', '1 Board Low 0', '1 Board Silent 0', '1 me 0']);
    // A board the app does not know falls back to noor.
    expect(ok(await api.friendsView(me.social, 'nonsense' as never)).board).toBe('noor_week');
  });
});
