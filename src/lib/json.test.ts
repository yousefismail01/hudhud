import { parseJson } from '@/lib/json';

describe('parseJson', () => {
  it('parses valid JSON', () => expect(parseJson('{"a":1}', {})).toEqual({ a: 1 }));
  it('falls back on invalid JSON', () => expect(parseJson('{oops', { z: 1 })).toEqual({ z: 1 }));
  it('falls back on an empty string', () => expect(parseJson('', [])).toEqual([]));
  it('falls back on null input', () => expect(parseJson(null, 5)).toBe(5));
  it('falls back when the JSON is the literal null', () => expect(parseJson('null', { k: 1 })).toEqual({ k: 1 }));
});
