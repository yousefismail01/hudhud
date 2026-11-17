import {
  buildRecord,
  COMPONENT_LINES,
  describeRecord,
  firstLines,
  LINE_MAX,
  MESSAGE_MAX,
  messageOf,
  parseRecord,
  reportText,
  serializeRecord,
  STACK_LINES,
  timeText,
} from './last-error';

const now = new Date('2026-11-17T19:03:00.000Z');

describe('messageOf', () => {
  it('names the kind of error, but not a plain Error', () => {
    expect(messageOf(new TypeError('undefined is not a function'))).toBe('TypeError: undefined is not a function');
    expect(messageOf(new Error('boom'))).toBe('boom');
    expect(messageOf(new Error(''))).toBe('Error');
  });

  it('takes anything that was thrown', () => {
    expect(messageOf('plain words')).toBe('plain words');
    expect(messageOf({ message: 'object with a message' })).toBe('object with a message');
    expect(messageOf({ code: 7 })).toBe('{"code":7}');
    expect(messageOf(42)).toBe('42');
    expect(messageOf(undefined)).toBe('Thrown: undefined');
    expect(messageOf(null)).toBe('Thrown: null');
    expect(messageOf('   ')).toBe('Unknown error');
  });

  it('survives what cannot be read', () => {
    const circular: Record<string, unknown> = {};
    circular.self = circular;
    expect(messageOf(circular)).toBe('Unreadable error');
    const hostile = Object.create(null, { message: { get: () => { throw new Error('no'); } } });
    expect(messageOf(hostile)).toBe('Unreadable error');
  });

  it('caps the length', () => {
    const text = messageOf(new Error('x'.repeat(5000)));
    expect(text.length).toBe(MESSAGE_MAX);
    expect(text.endsWith('…')).toBe(true);
  });
});

describe('firstLines', () => {
  it('keeps the first lines that say something, trimmed and capped', () => {
    expect(firstLines('\n   in Today\n\n   in Gate\n   in Root', 2)).toEqual(['in Today', 'in Gate']);
    expect(firstLines(`${'y'.repeat(900)}\nshort`, 5)[0].length).toBe(LINE_MAX);
    expect(firstLines(undefined, 3)).toEqual([]);
    expect(firstLines(12, 3)).toEqual([]);
  });
});

describe('buildRecord', () => {
  it('keeps the message, the first frames, the components, the route and the time', () => {
    const error = new TypeError('bad shape');
    error.stack = ['TypeError: bad shape', ...Array.from({ length: 40 }, (_, i) => `    at frame${i} (index.bundle:1:${i})`)].join('\n');
    const componentStack = Array.from({ length: 30 }, (_, i) => `\n    in Component${i}`).join('');
    const record = buildRecord(error, { source: 'screen', now, route: '/juz/3', componentStack });
    expect(record.message).toBe('TypeError: bad shape');
    expect(record.stack).toHaveLength(STACK_LINES);
    expect(record.stack[0]).toBe('at frame0 (index.bundle:1:0)');
    expect(record.components).toHaveLength(COMPONENT_LINES);
    expect(record.components[0]).toBe('in Component0');
    expect(record.route).toBe('/juz/3');
    expect(record.at).toBe('2026-11-17T19:03:00.000Z');
    expect(record.source).toBe('screen');
  });

  it('keeps a stack that begins with a frame (Hermes and JavaScriptCore forms)', () => {
    const hermes = new Error('x');
    hermes.stack = 'at render (address at index.android.bundle:1:2)\nat b (c:1:1)';
    expect(buildRecord(hermes, { source: 'app', now }).stack[0]).toBe('at render (address at index.android.bundle:1:2)');
    const jsc = new Error('x');
    jsc.stack = 'render@main.jsbundle:1:2\nb@main.jsbundle:3:4';
    expect(buildRecord(jsc, { source: 'app', now }).stack).toEqual(['render@main.jsbundle:1:2', 'b@main.jsbundle:3:4']);
  });

  it('tolerates throws that are not errors, with no stack and no route', () => {
    for (const thrown of ['words', 3, null, undefined, { any: 'thing' }, Symbol('s')]) {
      const record = buildRecord(thrown, { source: 'fatal', now });
      expect(record.message.length).toBeGreaterThan(0);
      expect(record.stack).toEqual([]);
      expect(record.components).toEqual([]);
      expect(record.route).toBeNull();
    }
  });

  it('stays small whatever was thrown', () => {
    const error = new Error('m'.repeat(10000));
    error.stack = Array.from({ length: 500 }, () => `at ${'f'.repeat(1000)}`).join('\n');
    const saved = serializeRecord(buildRecord(error, { source: 'root', now, route: `/${'r'.repeat(900)}`, componentStack: error.stack }));
    expect(saved.length).toBeLessThan(MESSAGE_MAX + (STACK_LINES + COMPONENT_LINES) * (LINE_MAX + 4) + 400);
  });
});

describe('parseRecord', () => {
  it('reads back what was saved', () => {
    const record = buildRecord(new RangeError('out'), { source: 'app', now, route: '/week', componentStack: '\n in Week' });
    expect(parseRecord(serializeRecord(record))).toEqual(record);
  });

  it('drops what is malformed', () => {
    for (const saved of [null, undefined, '', 'not json', '[]', '3', 'null', '{}', '{"message":""}', '{"message":"x"}', '{"message":"x","at":"never"}', '{"message":7,"at":"2026-11-17T19:03:00.000Z"}'])
      expect(parseRecord(saved)).toBeNull();
  });

  it('repairs the fields it can', () => {
    const record = parseRecord(JSON.stringify({ message: 'x', at: '2026-11-17T19:03:00.000Z', stack: 'nope', components: ['in A', 4, 'in B'], route: 9, source: 'elsewhere' }));
    expect(record).toEqual({ message: 'x', at: '2026-11-17T19:03:00.000Z', stack: [], components: ['in A', 'in B'], route: null, source: 'error' });
  });
});

describe('words', () => {
  // Jest runs in America/New_York.
  it('says the time in local terms', () => {
    expect(timeText('2026-11-17T19:03:00.000Z')).toBe('2026-11-17 14:03');
    expect(timeText('never')).toBe('');
  });

  it('describes the record briefly', () => {
    const record = buildRecord(new TypeError('bad shape'), { source: 'screen', now, route: '/juz/3' });
    expect(describeRecord(record)).toBe('TypeError: bad shape\n/juz/3 · 2026-11-17 14:03');
    expect(describeRecord({ ...record, route: null })).toBe('TypeError: bad shape\n2026-11-17 14:03');
  });

  it('gives the whole record for the log', () => {
    const error = new Error('boom');
    error.stack = 'Error: boom\n    at a (b:1:1)';
    const text = reportText(buildRecord(error, { source: 'app', now, route: '/', componentStack: '\n    in Gate' }));
    expect(text).toBe('boom\nsource: app; route: /; at: 2026-11-17T19:03:00.000Z\n  at a (b:1:1)\ncomponents:\n  in Gate');
  });
});
