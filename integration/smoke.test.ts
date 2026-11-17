import * as api from '@/lib/social/api';

import { admin, clientWith, ok, person, tokenFor } from './harness';

describe('the harness itself', () => {
  it('a new account has a profile, made by the trigger, read by the app', async () => {
    const maryam = await person('Maryam Test');
    expect(maryam.profile.displayName).toBe('Maryam Test');
    expect(maryam.profile.handle).toMatch(/^maryamtest\d{4}$/);
    expect(maryam.profile.avatar).toBeGreaterThan(0);
    expect(maryam.profile.photo).toBeNull();
  });

  it('requests run as the token’s role and user, not as the database owner', async () => {
    const a = await person('Role Check');
    expect(admin('select current_user')).toBe('postgres');
    ok(await api.setSharing(a.social));
    expect(admin(`select count(*) from public.share_settings where user_id = '${a.id}'`)).toBe('1');
    // The table gives select only, and only one's own row: a direct write is refused by the grants.
    const write = await a.client.from('share_settings').update({ friends_show: 0 }).eq('user_id', a.id);
    expect(write.error?.code).toBe('42501');
  });

  it('signed out, nothing answers', async () => {
    const out = clientWith(null);
    const view = await api.friendsView(out as unknown as api.SocialClient);
    expect(view.ok).toBe(false);
    const rows = await out.from('profiles').select('id');
    expect(rows.error).not.toBeNull();
  });

  it('a token signed with another secret is refused', async () => {
    const a = await person('Forged');
    // The signature's first character, not its last: the last one carries two unused bits, so 'A' for 'B' there is the same signature.
    const forged = tokenFor({ sub: a.id, role: 'authenticated' }).replace(/\.([^.])([^.]*)$/, (_, c: string, rest: string) => `.${c === 'A' ? 'B' : 'A'}${rest}`);
    const view = await api.friendsView(clientWith(forged) as unknown as api.SocialClient);
    expect(view.ok).toBe(false);
  });
});
