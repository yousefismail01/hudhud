/**
 * The pure side of About, Help and Report a problem: the version line and the
 * email a report opens. The report says only what build and what phone:
 * nothing about the reciter, their plan or their progress.
 */

export type AppInfo = {
  version: string;
  /** The native build number, or null where there is none to show (Expo Go, web). */
  build: string | null;
};

export type DeviceInfo = {
  model: string | null;
  os: string | null;
  osVersion: string | null;
};

/** "v1.0.0 (12)", or "v1.0.0" without a build. */
export function versionText(app: AppInfo): string {
  return app.build ? `v${app.version} (${app.build})` : `v${app.version}`;
}

/** "iPhone 15 Pro, iOS 17.5", with whatever is known. */
export function deviceText(device: DeviceInfo): string {
  const os = [device.os, device.osVersion].filter(Boolean).join(' ');
  return [device.model, os].filter(Boolean).join(', ') || 'Unknown device';
}

/** The body a report starts with: room to write, then the two facts support needs. */
export function reportBody(app: AppInfo, device: DeviceInfo): string {
  return `\n\n\n---\nHudhud ${versionText(app)}\n${deviceText(device)}`;
}

/** A mailto link with the subject and body filled in. */
export function reportMailUrl(to: string, app: AppInfo, device: DeviceInfo): string {
  const query = `subject=${encodeURIComponent('Hudhud: a problem')}&body=${encodeURIComponent(reportBody(app, device))}`;
  return `mailto:${to}?${query}`;
}
