import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';

import { MESSAGES } from '@/lib/account';
import { PHOTO_QUALITY, PHOTO_SIZE } from '@/lib/photo';

export type Picked = { status: 'picked'; uri: string } | { status: 'cancelled' } | { status: 'error'; message: string };

/**
 * "Choose a photo": the system's photo picker with its square crop, then the
 * result made small on the phone (a `PHOTO_SIZE` square JPEG) before anything
 * is uploaded. The system picker runs outside the app and hands over only the
 * one photo chosen, so the photo library permission is never asked for.
 * Called only from the reciter's own tap. Never throws.
 */
export async function pickPhoto(): Promise<Picked> {
  try {
    const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsEditing: true, aspect: [1, 1], shape: 'rectangle', quality: 1, exif: false });
    const asset = result.canceled ? null : result.assets?.[0];
    if (!asset) return { status: 'cancelled' };
    const work = ImageManipulator.manipulate(asset.uri);
    // The crop is square, but iOS is known to hand back a slightly off rectangle for some large photos: square it from the middle.
    const { width, height } = asset;
    if (width > 0 && height > 0 && width !== height) {
      const side = Math.min(width, height);
      work.crop({ originX: Math.floor((width - side) / 2), originY: Math.floor((height - side) / 2), width: side, height: side });
    }
    work.resize({ width: PHOTO_SIZE, height: PHOTO_SIZE });
    const image = await work.renderAsync();
    const saved = await image.saveAsync({ format: SaveFormat.JPEG, compress: PHOTO_QUALITY });
    return { status: 'picked', uri: saved.uri };
  } catch {
    return { status: 'error', message: MESSAGES.photo };
  }
}
