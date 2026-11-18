/**
 * Registering this phone's push token, without a loop. Asking expo-notifications
 * for a token makes iOS hand one out again, and expo-notifications announces
 * every token handed out to its push token listeners: a listener that asks for
 * the token again asks forever (1.0.8 sent about 200 requests a second until iOS
 * ended the app for memory). So:
 *
 * - the listener passes on the device token it was given; nothing asks again;
 * - a device token already registered (or being registered) is not registered again;
 * - one registration runs at a time; a token arriving meanwhile is taken after it.
 *
 * Pure: the native calls are injected, so this is tested with a fake that
 * announces a token on every ask, as iOS does.
 */

export type Registrar = {
  /** At launch, sign-in or permission: asks for the token and registers it (once per device token). */
  register: () => Promise<void>;
  /** The system handed out a device token (the push token listener). */
  tokenGiven: (deviceToken: string) => Promise<void>;
};

export function createRegistrar(deps: {
  /** The device token now (asks the system: this is what makes it announce one). */
  deviceToken: () => Promise<string>;
  /** Registers with the account; resolves whether it was kept. */
  send: (deviceToken: string) => Promise<boolean>;
}): Registrar {
  let done: string | null = null;
  let running: Promise<void> = Promise.resolve();

  const take = (token: string) => {
    running = running
      .then(async () => {
        if (!token || token === done) return;
        done = token;
        const kept = await deps.send(token).catch(() => false);
        // Not kept (offline, refused): the next launch, sign-in or new token tries again.
        if (!kept && done === token) done = null;
      })
      .catch(() => {});
    return running;
  };

  return {
    register: async () => {
      const token = await deps.deviceToken().catch(() => null);
      if (token) await take(token);
    },
    tokenGiven: (deviceToken) => take(deviceToken),
  };
}
