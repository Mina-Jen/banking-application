# Sinag — motion

Kept deliberately small: money screens should feel still.

**Signature moment:** none on the photograph. The one movement that carries the idea is the Transfer sheet rising from the bottom edge, the way the sun clears the horizon: money moves only when you ask it to.

| Moves | Trigger | What moves | Duration | Easing | Explains | Reduced motion |
| --- | --- | --- | --- | --- | --- | --- |
| Transfer / Deposit / Withdraw / Open account sheet | tap on the action | sheet slides up from the bottom, scrim fades in | 240ms | cubic-bezier(0.23, 1, 0.32, 1) | the sheet comes from where the action is | fade only, no slide |
| Button press | pointer down | button scales to 0.97 | 120ms | ease-out | the tap landed | no scale |
| Theme change | theme toggle | colours cross-fade | 220ms | ease-out | the same page, re-lit | instant swap |
| Loading skeleton | data loading | sheen sweeps the placeholder | 1.4s loop | linear | something is on its way | static placeholder |

Removed: the ambient background bloom (`body::before`), a fixed gradient wash; the photographs carry the light now. Nothing on the photograph moves: no parallax, no animated sun.
