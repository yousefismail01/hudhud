import { SymbolView } from 'expo-symbols';
import { View } from 'react-native';

import type { Tier } from '@/emblems/tiers';
import { Shield } from '@/ui/catalogue-art';
import { Picture } from '@/ui/picture';
import { color, usePalette } from '@/ui/tokens';

/**
 * The owner's 114 surah emblems (see assets/emblems/README.md): one gold
 * medallion, a different symbol at its heart for each surah, in mushaf order.
 * The art carries no name or number: those stay as text beside it.
 */
const EMBLEMS = [
  require('../../assets/emblems/001.png'),
  require('../../assets/emblems/002.png'),
  require('../../assets/emblems/003.png'),
  require('../../assets/emblems/004.png'),
  require('../../assets/emblems/005.png'),
  require('../../assets/emblems/006.png'),
  require('../../assets/emblems/007.png'),
  require('../../assets/emblems/008.png'),
  require('../../assets/emblems/009.png'),
  require('../../assets/emblems/010.png'),
  require('../../assets/emblems/011.png'),
  require('../../assets/emblems/012.png'),
  require('../../assets/emblems/013.png'),
  require('../../assets/emblems/014.png'),
  require('../../assets/emblems/015.png'),
  require('../../assets/emblems/016.png'),
  require('../../assets/emblems/017.png'),
  require('../../assets/emblems/018.png'),
  require('../../assets/emblems/019.png'),
  require('../../assets/emblems/020.png'),
  require('../../assets/emblems/021.png'),
  require('../../assets/emblems/022.png'),
  require('../../assets/emblems/023.png'),
  require('../../assets/emblems/024.png'),
  require('../../assets/emblems/025.png'),
  require('../../assets/emblems/026.png'),
  require('../../assets/emblems/027.png'),
  require('../../assets/emblems/028.png'),
  require('../../assets/emblems/029.png'),
  require('../../assets/emblems/030.png'),
  require('../../assets/emblems/031.png'),
  require('../../assets/emblems/032.png'),
  require('../../assets/emblems/033.png'),
  require('../../assets/emblems/034.png'),
  require('../../assets/emblems/035.png'),
  require('../../assets/emblems/036.png'),
  require('../../assets/emblems/037.png'),
  require('../../assets/emblems/038.png'),
  require('../../assets/emblems/039.png'),
  require('../../assets/emblems/040.png'),
  require('../../assets/emblems/041.png'),
  require('../../assets/emblems/042.png'),
  require('../../assets/emblems/043.png'),
  require('../../assets/emblems/044.png'),
  require('../../assets/emblems/045.png'),
  require('../../assets/emblems/046.png'),
  require('../../assets/emblems/047.png'),
  require('../../assets/emblems/048.png'),
  require('../../assets/emblems/049.png'),
  require('../../assets/emblems/050.png'),
  require('../../assets/emblems/051.png'),
  require('../../assets/emblems/052.png'),
  require('../../assets/emblems/053.png'),
  require('../../assets/emblems/054.png'),
  require('../../assets/emblems/055.png'),
  require('../../assets/emblems/056.png'),
  require('../../assets/emblems/057.png'),
  require('../../assets/emblems/058.png'),
  require('../../assets/emblems/059.png'),
  require('../../assets/emblems/060.png'),
  require('../../assets/emblems/061.png'),
  require('../../assets/emblems/062.png'),
  require('../../assets/emblems/063.png'),
  require('../../assets/emblems/064.png'),
  require('../../assets/emblems/065.png'),
  require('../../assets/emblems/066.png'),
  require('../../assets/emblems/067.png'),
  require('../../assets/emblems/068.png'),
  require('../../assets/emblems/069.png'),
  require('../../assets/emblems/070.png'),
  require('../../assets/emblems/071.png'),
  require('../../assets/emblems/072.png'),
  require('../../assets/emblems/073.png'),
  require('../../assets/emblems/074.png'),
  require('../../assets/emblems/075.png'),
  require('../../assets/emblems/076.png'),
  require('../../assets/emblems/077.png'),
  require('../../assets/emblems/078.png'),
  require('../../assets/emblems/079.png'),
  require('../../assets/emblems/080.png'),
  require('../../assets/emblems/081.png'),
  require('../../assets/emblems/082.png'),
  require('../../assets/emblems/083.png'),
  require('../../assets/emblems/084.png'),
  require('../../assets/emblems/085.png'),
  require('../../assets/emblems/086.png'),
  require('../../assets/emblems/087.png'),
  require('../../assets/emblems/088.png'),
  require('../../assets/emblems/089.png'),
  require('../../assets/emblems/090.png'),
  require('../../assets/emblems/091.png'),
  require('../../assets/emblems/092.png'),
  require('../../assets/emblems/093.png'),
  require('../../assets/emblems/094.png'),
  require('../../assets/emblems/095.png'),
  require('../../assets/emblems/096.png'),
  require('../../assets/emblems/097.png'),
  require('../../assets/emblems/098.png'),
  require('../../assets/emblems/099.png'),
  require('../../assets/emblems/100.png'),
  require('../../assets/emblems/101.png'),
  require('../../assets/emblems/102.png'),
  require('../../assets/emblems/103.png'),
  require('../../assets/emblems/104.png'),
  require('../../assets/emblems/105.png'),
  require('../../assets/emblems/106.png'),
  require('../../assets/emblems/107.png'),
  require('../../assets/emblems/108.png'),
  require('../../assets/emblems/109.png'),
  require('../../assets/emblems/110.png'),
  require('../../assets/emblems/111.png'),
  require('../../assets/emblems/112.png'),
  require('../../assets/emblems/113.png'),
  require('../../assets/emblems/114.png'),
] as const;

type EmblemProps = {
  surah: number;
  size: number;
  tier?: Tier;
  /** Not earned yet: a grey medal with the symbol faintly through it, and a lock. */
  locked?: boolean;
  /** Slipping: faded, keeping its tier. */
  dim?: boolean;
  /** The medallion alone, with no tier shield: for a share card. */
  bare?: boolean;
};

/**
 * A surah's emblem. The art is all gold, so the tier (time held solid) is the
 * league shield at its foot; a locked emblem is greyed with a lock there
 * instead. Decorative: label the row or button around it.
 */
export function Emblem({ surah, size, tier = 'seed', locked, dim, bare }: EmblemProps) {
  const source = EMBLEMS[surah - 1] ?? EMBLEMS[0];
  const badge = Math.round(size * 0.36);
  const palette = usePalette();
  const foot = { position: 'absolute', right: -size * 0.02, bottom: 0 } as const;
  if (locked) {
    return (
      <View accessible={false} style={{ width: size, height: size }}>
        {/* The medal's shape in the locked grey, its symbol showing faintly through. */}
        <Picture source={source} tintColor={palette.color.lockedRing} style={{ position: 'absolute', width: size, height: size }} />
        <Picture source={source} style={{ width: size, height: size, opacity: 0.22 }} />
        <View
          style={[
            foot,
            {
              width: badge * 0.8,
              height: badge * 0.8,
              borderRadius: badge,
              backgroundColor: color.lockedFace,
              borderWidth: Math.max(1.5, size * 0.02),
              borderColor: palette.color.lockedRing,
              alignItems: 'center',
              justifyContent: 'center',
            },
          ]}>
          <SymbolView accessible={false} name="lock.fill" size={badge * 0.4} weight="bold" tintColor={color.lockedInk} />
        </View>
      </View>
    );
  }
  return (
    <View accessible={false} style={{ width: size, height: size, opacity: dim ? 0.5 : 1 }}>
      <Picture source={source} style={{ width: size, height: size }} />
      {bare ? null : (
        <View style={foot}>
          <Shield tier={tier} size={badge} />
        </View>
      )}
    </View>
  );
}
