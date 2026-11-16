import { deviceText, reportBody, reportMailUrl, versionText } from './support';

const app = { version: '1.0.0', build: '12' };
const phone = { model: 'iPhone 15 Pro', os: 'iOS', osVersion: '17.5' };

describe('versionText', () => {
  it('shows the build when there is one', () => {
    expect(versionText(app)).toBe('v1.0.0 (12)');
    expect(versionText({ version: '1.0.0', build: null })).toBe('v1.0.0');
  });
});

describe('deviceText', () => {
  it('says the model and the system', () => {
    expect(deviceText(phone)).toBe('iPhone 15 Pro, iOS 17.5');
  });

  it('says what it knows', () => {
    expect(deviceText({ model: null, os: 'iOS', osVersion: null })).toBe('iOS');
    expect(deviceText({ model: 'iPhone', os: null, osVersion: null })).toBe('iPhone');
    expect(deviceText({ model: null, os: null, osVersion: null })).toBe('Unknown device');
  });
});

describe('reportMailUrl', () => {
  const url = reportMailUrl('support@hudhudhifz.com', app, phone);

  it('is a mailto with the version and the device in the body', () => {
    expect(url.startsWith('mailto:support@hudhudhifz.com?subject=')).toBe(true);
    const body = decodeURIComponent(url.split('&body=')[1]);
    expect(body).toBe(reportBody(app, phone));
    expect(body).toContain('Hudhud v1.0.0 (12)');
    expect(body).toContain('iPhone 15 Pro, iOS 17.5');
  });

  it('leaves no raw space, newline or ampersand in the query', () => {
    const query = url.slice(url.indexOf('?') + 1);
    expect(query).not.toMatch(/\s/);
    expect(query.split('&')).toHaveLength(2);
  });

  it('says nothing but the build and the phone', () => {
    const lines = reportBody(app, phone).split('\n').filter(Boolean);
    expect(lines).toEqual(['---', 'Hudhud v1.0.0 (12)', 'iPhone 15 Pro, iOS 17.5']);
  });
});
