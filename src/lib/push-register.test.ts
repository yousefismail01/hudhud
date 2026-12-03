import { createRegistrar, type Registrar } from '@/lib/push-register';

/** As iOS and expo-notifications do: every ask for the device token announces it to the listener. */
function fakeSystem(options: { token?: string; sendOk?: boolean } = {}) {
  const calls = { asks: 0, sends: [] as string[] };
  let token = options.token ?? 'device-a';
  let listener: ((t: string) => void) | null = null;
  const registrar: Registrar = createRegistrar({
    deviceToken: async () => {
      calls.asks++;
      const t = token;
      // The announcement arrives beside the answer.
      setTimeout(() => listener?.(t), 0);
      return t;
    },
    send: async (t) => {
      calls.sends.push(t);
      return options.sendOk ?? true;
    },
  });
  listener = (t) => void registrar.tokenGiven(t);
  return {
    registrar,
    calls,
    newToken: (t: string) => {
      token = t;
      listener?.(t);
    },
  };
}

const settle = async () => {
  for (let i = 0; i < 20; i++) await new Promise((r) => setTimeout(r, 0));
};

test('registering asks once and sends once, though the system announces the token back', async () => {
  const sys = fakeSystem();
  await sys.registrar.register();
  await settle();
  expect(sys.calls.asks).toBe(1);
  expect(sys.calls.sends).toEqual(['device-a']);
});

test('a new token from the system is sent, without asking for it again', async () => {
  const sys = fakeSystem();
  await sys.registrar.register();
  await settle();
  sys.newToken('device-b');
  await settle();
  expect(sys.calls.asks).toBe(1);
  expect(sys.calls.sends).toEqual(['device-a', 'device-b']);
});

test('the same token announced many times is sent once', async () => {
  const sys = fakeSystem();
  await Promise.all(Array.from({ length: 50 }, () => sys.registrar.tokenGiven('device-a')));
  await settle();
  expect(sys.calls.sends).toEqual(['device-a']);
});

test('a refused send never loops: it is tried again only when asked again', async () => {
  const sys = fakeSystem({ sendOk: false });
  await sys.registrar.register();
  await settle();
  expect(sys.calls.asks).toBe(1);
  // The answer and its announcement: at most once each, never a chain.
  expect(sys.calls.sends.length).toBeLessThanOrEqual(2);
  await sys.registrar.register();
  await settle();
  expect(sys.calls.asks).toBe(2);
  expect(sys.calls.sends.length).toBeLessThanOrEqual(4);
});

test('a failing ask sends nothing', async () => {
  const send = jest.fn();
  const registrar = createRegistrar({ deviceToken: () => Promise.reject(new Error('no')), send });
  await registrar.register();
  await settle();
  expect(send).not.toHaveBeenCalled();
});
