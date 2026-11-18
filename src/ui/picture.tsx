import { Image, type ImageProps } from 'expo-image';

/**
 * Every piece of the owner's bundled art is drawn through this, not React
 * Native's `Image`. React Native decodes a bundled PNG at its full size whatever
 * it is drawn at (a 768-pixel Hudhud frame is 2.3 MB of memory at 40 points);
 * `expo-image` decodes it at the size it is drawn (`allowDownscaling`, on by
 * default). Contain, no transition, and no memory cache by default (`disk`):
 * measured on a Release build, a memory cache kept every size of every frame
 * and emblem decoded (40 MB more after a walk round the app), while decoding a
 * bundled file again is a few milliseconds off the main thread.
 *
 * `tintColor` is read from the prop only (not from `style`), and must be a plain
 * colour string: resolve a token with `usePalette()` first.
 */
export function Picture({ contentFit = 'contain', cachePolicy = 'disk', transition = null, ...props }: ImageProps) {
  return <Image contentFit={contentFit} cachePolicy={cachePolicy} transition={transition} {...props} />;
}
