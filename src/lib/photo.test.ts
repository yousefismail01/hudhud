import { MESSAGES } from './account';
import { isLocalPhoto, PHOTO_MAX_BYTES, PHOTO_TYPE, photoFailure, photoOf, photoPath, photoSource, readPhotoVersion } from './photo';

// Jest runs from the project root.
const fs = jest.requireActual<{ readFileSync: (path: string, encoding: 'utf8') => string }>('fs');
const SQL = fs.readFileSync(`${process.cwd()}/supabase/migrations/20261116170000_profile_photos.sql`, 'utf8');

const ID = '3f2b8c1e-9a4d-4e6f-8b1a-2c3d4e5f6a7b';
const CONFIG = { url: 'https://abc.supabase.co', key: 'sb_publishable_x' };

describe('photoPath', () => {
  it('is the one object of a user', () => {
    expect(photoPath(ID)).toBe(`${ID}/photo.jpg`);
    expect(photoPath(ID.toUpperCase())).toBe(`${ID}/photo.jpg`);
  });

  it('refuses anything that is not a user id', () => {
    for (const bad of ['', 'me', '../other', `${ID}/..`, `${ID}?x=1`, 'https://evil.example/a']) expect(photoPath(bad)).toBeNull();
  });

  it('matches the path and the limits the migration sets', () => {
    expect(SQL).toContain(`who::text || '/photo.jpg'`);
    expect(SQL).toContain(`values ('avatars', 'avatars', false, ${PHOTO_MAX_BYTES}, array['${PHOTO_TYPE}'])`);
  });
});

describe('readPhotoVersion', () => {
  it('takes a positive whole number and nothing else', () => {
    expect(readPhotoVersion(1794855549)).toBe(1794855549);
    for (const bad of [0, -1, 1.5, '7', null, undefined, NaN, Infinity, {}, 'https://evil.example/a.jpg']) expect(readPhotoVersion(bad)).toBeNull();
  });
});

describe('photoOf', () => {
  it('is null without a photo', () => {
    expect(photoOf(null)).toBeNull();
    expect(photoOf({ id: ID })).toBeNull();
    expect(photoOf({ id: ID, photo: null })).toBeNull();
    expect(photoOf({ id: ID, photo: 7 })).toEqual({ id: ID, version: 7 });
  });
});

describe('photoSource', () => {
  it('loads only from this project, with the viewer’s session', () => {
    const source = photoSource(CONFIG, { id: ID, version: 7 }, 'jwt')!;
    expect(source.uri).toBe(`https://abc.supabase.co/storage/v1/object/authenticated/avatars/${ID}/photo.jpg`);
    expect(source.headers).toEqual({ Authorization: 'Bearer jwt', apikey: 'sb_publishable_x' });
  });

  it('keys the cache by person and version, not by session', () => {
    const a = photoSource(CONFIG, { id: ID, version: 7 }, 'jwt-one')!;
    const b = photoSource(CONFIG, { id: ID, version: 7 }, 'jwt-two')!;
    const c = photoSource(CONFIG, { id: ID, version: 8 }, 'jwt-two')!;
    expect(a.cacheKey).toBe(b.cacheKey);
    expect(c.cacheKey).not.toBe(b.cacheKey);
  });

  it('is null without a project, a session or a real reference', () => {
    expect(photoSource(null, { id: ID, version: 7 }, 'jwt')).toBeNull();
    expect(photoSource(CONFIG, { id: ID, version: 7 }, null)).toBeNull();
    expect(photoSource(CONFIG, { id: 'x', version: 7 }, 'jwt')).toBeNull();
    expect(photoSource(CONFIG, { id: `${ID}/../../x`, version: 7 }, 'jwt')).toBeNull();
    expect(photoSource(CONFIG, { id: ID, version: 0 }, 'jwt')).toBeNull();
    expect(photoSource(CONFIG, null, 'jwt')).toBeNull();
  });

  it('takes a picked file from this phone, and no other address', () => {
    expect(photoSource(null, { uri: 'file:///var/mobile/cache/a.jpg' }, null)?.uri).toBe('file:///var/mobile/cache/a.jpg');
    expect(photoSource(CONFIG, { uri: 'https://evil.example/a.jpg' }, 'jwt')).toBeNull();
    expect(photoSource(CONFIG, { uri: 'data:image/jpeg;base64,AAAA' }, 'jwt')).toBeNull();
    expect(isLocalPhoto('file://evil.example/a.jpg')).toBe(false);
  });
});

describe('photoFailure', () => {
  const said = (error: unknown) => {
    const result = photoFailure(error);
    return result.status === 'error' ? result.message : result.status;
  };

  it('says what it can in plain words', () => {
    expect(said({ message: 'Bucket not found', statusCode: '404' })).toBe(MESSAGES.photosNotReady);
    expect(said({ code: 'PGRST202', message: 'Could not find the function public.set_profile_photo' })).toBe(MESSAGES.photosNotReady);
    expect(said({ message: 'The object exceeded the maximum allowed size', statusCode: '413' })).toBe(MESSAGES.photoTooBig);
    expect(said(new TypeError('Network request failed'))).toBe(MESSAGES.offline);
    expect(said({ code: '54000', message: 'Too many tries', status: 429 })).toBe(MESSAGES.rateLimited);
  });

  it('is one line for anything else, never a cancel or a raw message', () => {
    expect(said({ message: 'new row violates row-level security policy', statusCode: '403' })).toBe(MESSAGES.photo);
    expect(said({ code: 'ERR_CANCELED' })).toBe(MESSAGES.photo);
    expect(said(null)).toBe(MESSAGES.photo);
  });
});
