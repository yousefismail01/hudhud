# Avatars

Six from the owner's "Artwork Gaps Kit", 448 px (shown up to 150 pt), transparent, a symbol in a gold ring. Mapped in `src/ui/avatar.tsx` (`AVATARS`, `Avatar`).

The stored number (`profiles.avatar`, 0–5) indexes `AVATARS`: append, never reorder. 0–4 were colours before (emerald, gold, blue, coral, sand) and now show the nearest drawing.

| # | Asset |
| --- | --- |
| 0 | `avatar_sprout.png` |
| 1 | `avatar_sunflower.png` |
| 2 | `avatar_feather.png` |
| 3 | `avatar_lantern.png` |
| 4 | `avatar_crescent.png` |
| 5 | `avatar_mushaf.png` |

Used on Account (the picker and the large avatar), Friends (each row; your own row shows your account's avatar when signed in) and a friend's update link. Friends shared by link choose none, so theirs is picked from their id (`hueIndex(id, 6)`), the same on every phone.
