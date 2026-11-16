# Hifz Journey Path Nodes

Eight individual transparent PNG sprites for the Journey path. All are **1254 × 1254 px** with a shared 2.5D elliptical camera angle and light coming from the upper-left.

| Filename | State | Visual treatment |
| --- | --- | --- |
| `locked.png` | Not started | Soft grey/lavender tier |
| `current.png` | Current lesson | Lifted turquoise with soft active halo |
| `memorizing.png` | Memorizing | Golden yellow/amber progress ring |
| `solid.png` | Solid | Bright emerald/jade |
| `shaky.png` | Shaky | Sand/taupe with interrupted ring |
| `slipping.png` | Needs rescue | Coral with small fragmented center ring |
| `settled.png` | Settled | Calm teal with a cream star |
| `juz_complete.png` | Juz complete | Oversized double-height teal/gold podium |

## Expo / React Native

Copy these eight PNGs into your app's assets folder. React Native requires static paths in `require()` calls:

```ts
export const journeyNodeImages = {
  locked: require('./locked.png'),
  current: require('./current.png'),
  memorizing: require('./memorizing.png'),
  solid: require('./solid.png'),
  shaky: require('./shaky.png'),
  slipping: require('./slipping.png'),
  settled: require('./settled.png'),
  juzComplete: require('./juz_complete.png'),
} as const;
```

The art has empty margins on the square canvas. Render using `resizeMode="contain"` and keep a uniform image view size for all standard nodes. For Juz completion, increase the view size.

The sprites are static PNGs; animate their opacity, translation, scale and small rotation in your app for the Journey interaction. For sharpest rendering, avoid upscaling past their source resolution.
