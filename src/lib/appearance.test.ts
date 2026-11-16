import { readAppearance } from '@/lib/appearance';
import { color, palettes, resolve } from '@/ui/tokens';

describe('appearance', () => {
  it('reads a saved choice and follows the phone for anything else', () => {
    expect(readAppearance('dark')).toBe('dark');
    expect(readAppearance('light')).toBe('light');
    expect(readAppearance('system')).toBe('system');
    expect(readAppearance(null)).toBe('system');
    expect(readAppearance('{"broken"')).toBe('system');
  });

  it('resolves a dynamic token to the theme it is drawn in', () => {
    expect(resolve(color.canvas, 'light')).toBe(palettes.light.color.canvas);
    expect(resolve(color.canvas, 'dark')).toBe(palettes.dark.color.canvas);
    expect(resolve('#123456', 'dark')).toBe('#123456');
  });
});
