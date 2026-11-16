# Hudhud — Hifz App Mascot Pack

An original hoopoe-bird guide for the Hifz iOS app, illustrated in a bright, simple, layered 2.5D learning-game style. The mascot refers to the **hudhud** mentioned in the story of Prophet Sulayman in Surah An-Naml.

## Included transparent PNG poses

| File | App use |
| --- | --- |
| `idle.png` | Today dashboard, general guidance, loading |
| `blink.png` | Periodic blink within idle animation |
| `wave.png` | Greeting, returning to the app, onboarding |
| `thinking.png` | Starting a recitation, reviewing a plan |
| `encourage.png` | Encouragement after a difficult revision |
| `celebrate.png` | Task completed, a new milestone or Juz |
| `sleep.png` | Evening/rest mode, completed daily plan |
| `fly_up.png` | First flight animation keyframe |
| `fly_down.png` | Second flight animation keyframe |
| `reciting.png` | When reciting aloud, speaking guidance |
| `listening.png` | Listening and waiting for input |
| `surprised.png` | New discovery or surprise reward |
| `determined.png` | Beginning a challenging task |
| `proud.png` | Quiet pride after steady progress |
| `comfort.png` | Reassurance when revision is difficult |
| `guide.png` | Pointing users toward their next lesson |
| `laugh.png` | Small moments of delight |

All 17 files are RGBA PNGs with transparent backgrounds. They are stand-alone pose images, **not** continuous video animations or a fully rigged vector puppet. The supplied React Native component adds idle motion, a periodic blink, a wing-flap cycle, and mood-specific bobbing/rotation. More elaborate animation can later be created with a manually rigged Rive or Lottie version of this character.

## Expo / React Native usage

1. Place this whole `hudhud_kit` folder somewhere in the React Native project, for example `src/components/hudhud/`.
2. Import the component:

```tsx
import { Hudhud } from '../components/hudhud/Hudhud';

<Hudhud mood="idle" size={96} />
<Hudhud mood="fly" size={140} />
<Hudhud mood="celebrate" size={160} />
```

`mood` can be `idle`, `wave`, `thinking`, `encourage`, `celebrate`, `sleep`, `fly`, `reciting`, `listening`, `surprised`, `determined`, `proud`, `comfort`, `guide`, or `laugh`. It uses React Native's built-in `Animated` API and respects the iOS Reduce Motion system setting. No extra animation dependencies are required.

The PNGs have the same square canvas dimensions to support easy swapping. Because these poses were independently illustrated, tiny silhouette shifts can be visible during the fast flight cycle. For frame-perfect animation, align and redraw corresponding keyframes in a vector editor, or rig a single vector master.

## Suggested app moments

- **Onboarding:** `wave`
- **Today:** `idle`
- **Journey / moving along Juz path:** `fly`
- **Before recitation:** `thinking`
- **Shaky revision:** `encourage`
- **Memorization completed:** `celebrate`
- **End of day:** `sleep`
- **Listening before rating:** `listening`
- **During a recitation prompt:** `reciting`
- **Next step hint:** `guide`
- **Hard-earned consistency:** `proud`
- **Revision needs work:** `comfort`

No Qur'anic text is printed on the bird or treated as decoration. Keep companion animations secondary to recitation and memorization content.

## Added later (owner's "App Identity & Hudhud Poses" pack)

| File | Use |
| --- | --- |
| `fly_mid.png` | Middle wing position, between `fly_up` and `fly_down` |
| `reading_mushaf.png` | Hudhud reading a blank open mushaf on a rehal |
| `on_node.png` | Hudhud standing on a current-state journey node (node included in the image) |
| `lantern.png` | Hudhud beside the Lock in lantern (lantern included in the image) |

The pack's notes: the wing frame was drawn as an in-between but independently, so align it to the same anchors as the other two and test the motion on a device.

## Level 2 animation frames (owner's "Hudhud Level 2" pack)

| Animation | Files | Suggested order |
| --- | --- | --- |
| Blink | `blink_half.png` | idle → blink_half → blink → blink_half → idle |
| Flight | `fly_mid.png` | fly_up → fly_mid → fly_down → fly_mid |
| Wave | `wave_low.png`, `wave_mid.png`, `wave_high.png` | low → mid → wave → high → wave → mid → low |
| Jump | `crouch.png`, `jump.png` | idle → crouch → jump → crouch → idle |
| Looking | `look_left.png`, `look_right.png`, `look_up.png` | idle → look → idle |

From the pack's notes: the frames were drawn with the originals as reference but are not pixel-locked, so check each sequence frame by frame on a device before shipping. Measured on the 1254 px source canvas, feet bottoms sit at about y=1044–1046 (flight), 1049–1051 (blink) and 1054–1057 (wave). The crouch's feet end at about y=1003: shift it down by 46 px of source canvas (46 × renderedWidth / 1254 points) to share the idle baseline. The jump is airborne on purpose and does not share the baseline.

## Level 3 frames (owner's "Hudhud Level 3" pack)

Drawn at 1254 px as reference-guided variants, not pixel-locked. `scripts/build-mascot-frames.py` registers each against its base pose and writes it at 768 px like the rest; the corrections it found are in `scripts/mascot-registration.json`. Blinks, looks and the ruffle are *patched*: the file is the base pose with only the changed eye, beak or crest let through, so nothing else can shimmer. Unpatched frames have their body teal matched to their base.

| Use | Files |
| --- | --- |
| Blink and looks per pose | `guide_blink`, `guide_look_left/right/up`; `thinking_…`; `listening_…`; `proud_blink` only |
| A pose's own hop | `celebrate_crouch/jump`, `proud_crouch/jump`, `wave_crouch/jump` (crouches on the base's baseline; jumps keep their drawn height, see `JUMP_LIFT` in `src/ui/hudhud.tsx`) |
| Flight | `fly_half_open` (beat: up → half → mid → down → mid → half), `fly_glide` (middle of a long flight), `fly_landing` (feet out before touchdown), `fly_back` (the turn in the air, never edge-on) |
| Feather shake | `feather_ruffle` (idle only) |

Left out: `proud_look_left/right/up`. Proud's eye is closed in contentment, and these open a small dark eye, which reads as a different bird for a moment.
