/**
 * The language filter, on the phone: the same folding and matching as the
 * server's (supabase/migrations/20261116180000_language_filter.sql), so a
 * person sees a refusal before sending. The server is the authority: its list
 * is a table the owner can edit, and this copy is only the list it started
 * with (a test compares the two). Pure.
 */

export type TermKind = 'word' | 'part';

/** The server's starting list. 'word': the whole word; 'part': anywhere inside one. */
export const BLOCKED_TERMS: readonly (readonly [string, TermKind])[] = [
  ['fuck', 'part'], ['fuk', 'word'], ['fck', 'word'], ['phuck', 'part'], ['motherfucker', 'part'],
  ['shit', 'word'], ['shitty', 'word'], ['bullshit', 'word'], ['shite', 'word'], ['shithead', 'part'],
  ['bitch', 'part'], ['bastard', 'part'], ['asshole', 'part'], ['arsehole', 'part'], ['ass', 'word'], ['arse', 'word'],
  ['dick', 'word'], ['dickhead', 'part'], ['cock', 'word'], ['cocksucker', 'part'], ['cunt', 'word'], ['twat', 'word'],
  ['pussy', 'word'], ['whore', 'part'], ['slut', 'word'], ['slutty', 'word'], ['hoe', 'word'], ['skank', 'word'],
  ['wanker', 'part'], ['wank', 'word'], ['jerkoff', 'part'], ['douche', 'word'], ['douchebag', 'part'], ['prick', 'word'],
  ['piss', 'word'], ['pissed', 'word'], ['crap', 'word'], ['bollocks', 'word'], ['bugger', 'word'],
  ['porn', 'word'], ['porno', 'word'], ['pornhub', 'part'], ['sex', 'word'], ['sexy', 'word'], ['sexting', 'part'],
  ['nude', 'word'], ['nudes', 'word'], ['naked', 'word'], ['horny', 'word'], ['boobs', 'word'], ['tits', 'word'], ['titties', 'word'],
  ['penis', 'word'], ['vagina', 'word'], ['cum', 'word'], ['blowjob', 'part'], ['handjob', 'part'], ['dildo', 'part'],
  ['masturbate', 'part'], ['orgasm', 'part'], ['rape', 'word'], ['raped', 'word'], ['rapist', 'word'], ['molest', 'part'], ['pedo', 'word'], ['pedophile', 'part'],
  ['nigger', 'word'], ['nigga', 'word'], ['niga', 'word'], ['negro', 'word'], ['faggot', 'part'], ['fag', 'word'], ['dyke', 'word'], ['tranny', 'word'],
  ['retard', 'word'], ['retarded', 'word'], ['kike', 'word'], ['chink', 'word'], ['spic', 'word'], ['gook', 'word'], ['wetback', 'part'],
  ['raghead', 'part'], ['towelhead', 'part'], ['sandnigger', 'part'], ['cameljockey', 'part'],
  ['kys', 'word'], ['stfu', 'word'], ['gtfo', 'word'], ['wtf', 'word'],
  ['sharmouta', 'part'], ['sharmuta', 'part'], ['sharmoota', 'part'], ['sharmota', 'part'], ['charmouta', 'part'],
  ['kuss', 'word'], ['koss', 'word'], ['kess', 'word'], ['kosomak', 'part'], ['kusomak', 'part'], ['kusumak', 'part'], ['kosomk', 'part'],
  ['khara', 'word'], ['khawal', 'word'], ['manyak', 'part'], ['manyouk', 'part'], ['manyok', 'part'], ['metnak', 'part'], ['mitnak', 'part'],
  ['qahba', 'part'], ['kahba', 'part'], ['gahba', 'part'], ['ahbal', 'word'], ['zamel', 'word'], ['zebi', 'word'], ['zobi', 'word'], ['zubi', 'word'],
  ['neek', 'word'], ['nikomak', 'part'], ['ayre', 'word'], ['ayri', 'word'], ['tiz', 'word'], ['teez', 'word'], ['labwa', 'word'],
  ['كس', 'word'], ['كسمك', 'part'], ['كسامك', 'part'], ['كسختك', 'part'], ['شرموط', 'part'], ['قحبه', 'part'], ['قحاب', 'part'],
  ['زب', 'word'], ['زبي', 'word'], ['خرا', 'word'], ['خره', 'word'], ['منيوك', 'part'], ['منيك', 'part'], ['متناك', 'part'], ['نيك', 'word'], ['انيك', 'word'],
  ['عرص', 'word'], ['خول', 'word'], ['طيز', 'word'], ['طيزك', 'word'], ['لبوه', 'word'], ['عاهره', 'part'], ['ديوث', 'part'], ['زامل', 'word'], ['ايري', 'word'],
];

const INVISIBLE = /[​-‏⁠-⁤﻿­ً-ٰٟـ]/g;
const FROM = 'àáâãäåāçèéêëēìíîïīñòóôõöōùúûüūýÿ@$013457أإآٱىة';
const TO = 'aaaaaaaceeeeeiiiiinoooooouuuuuyyasoieastاااايه';
const MAP = new Map([...FROM].map((c, i) => [c, [...TO][i]]));
const SPLIT = /[^a-z0-9ء-ي]+/;

/** The form text and terms are compared in: lower case, no accents or tashkeel, no hidden characters, leetspeak undone. */
export function fold(input: string): string {
  const base = input.toLowerCase().replace(INVISIBLE, '').replace(/([a-z])!(?=[a-z])/g, '$1i');
  let out = '';
  for (const c of base) out += MAP.get(c) ?? c;
  return out;
}

/** A term as a pattern over folded words: letters may be stretched, a doubled letter stays at least doubled. */
export function termPattern(term: string, kind: TermKind): string | null {
  const t = fold(term);
  if (!/^[a-z0-9ء-ي]+$/.test(t)) return null;
  let body = '';
  const chars = [...t];
  for (let i = 0; i < chars.length; ) {
    let n = 1;
    while (chars[i + n] === chars[i]) n++;
    body += chars[i] + (n === 1 ? '+' : `{${n},}`);
    i += n;
  }
  return kind === 'part' ? body : `^${body}s?$`;
}

const PATTERNS = BLOCKED_TERMS.map(([term, kind]) => new RegExp(termPattern(term, kind) ?? '$^'));

/** Does this text contain a blocked term? Whole words, stretched letters, and letters spelled apart. */
export function hasBlocked(input: string | null | undefined): boolean {
  if (!input) return false;
  const tokens = fold(input).split(SPLIT).filter(Boolean);
  const words = [...tokens];
  // Letters set apart ("f u c k", "f.u.c.k") read as one word.
  let run: string[] = [];
  const flush = () => {
    if (run.length >= 3) words.push(run.join(''));
    run = [];
  };
  for (const token of tokens) {
    if ([...token].length === 1) run.push(token);
    else flush();
  }
  flush();
  return words.some((word) => PATTERNS.some((pattern) => pattern.test(word)));
}

const DIGITS = '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹';
const CONTACT = [
  /(https?:\/\/|www\.)/,
  /[a-z0-9-]{2,}\.(com|net|org|app|info|xyz|link|site|online|live|chat)($|[^a-z])/,
  /[a-z0-9-]{2,} ?(\(dot\)|\[dot\]| dot ) ?(com|net|org)($|[^a-z])/,
  /[^\s@]+@[^\s@]+\.[a-z]{2,}/,
  /(^|\s)@[a-z0-9_.]{3,}/,
  /(^|[^a-z])(whatsapp|whats app|telegram|snapchat|instagram|insta|discord|tiktok|facebook|messenger|skype|kik|wechat)($|[^a-z])/,
  /[0-9](?:[ ().-]{0,2}[0-9]){8,}/,
];

/** A way to reach someone outside the app: a link, an email, a phone number, a social handle. */
export function hasContact(input: string | null | undefined): boolean {
  if (!input) return false;
  let s = '';
  for (const c of input.toLowerCase()) {
    const i = DIGITS.indexOf(c);
    s += i < 0 ? c : String(i % 10);
  }
  return CONTACT.some((pattern) => pattern.test(s));
}

export type TextProblem = 'language' | 'contact';

/** What the server would refuse this text for, if anything. `contact` checks for links and numbers too. */
export function textProblem(input: string | null | undefined, options: { contact?: boolean } = {}): TextProblem | null {
  if (hasBlocked(input)) return 'language';
  if (options.contact && hasContact(input)) return 'contact';
  return null;
}

export const PROBLEM_WORD: Record<TextProblem, string> = {
  language: 'Please use other words.',
  contact: 'No links, emails or phone numbers.',
};

/** The server's own refusals (SQLSTATE HB001 / HB002), for a write the phone's copy of the list let through. */
export const FILTER_CODES: Record<string, TextProblem> = { HB001: 'language', HB002: 'contact' };
