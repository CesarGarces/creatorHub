# Live Roulette — UI screens

Rendered from the real pages and components (`apps/web`) against a real live
engine (`/live` Socket.IO namespace) with real viewer connections. See
ARCHITECTURE.md §14j.

| File                                                                 | Screen                                                           |
| -------------------------------------------------------------------- | ---------------------------------------------------------------- |
| `00-overview-creator.webp`                                           | Creator (host) flow at a glance                                  |
| `00-overview-guest.webp`                                             | Guest (viewer) flow at a glance                                  |
| `01-games`                                                           | Sidebar → **Games** hub                                          |
| `02-create-text-mode` · `03-create-colors-mode`                      | Configure: text slots with `+`, or colors                        |
| `04-host-panel-ready` · `08-host-panel-audience`                     | Host panel: share link, audience joining                         |
| `10-host-game-spinning` · `12-host-game-result`                      | Host during the spin / with the result                           |
| `22-host-end-confirm`                                                | Ending the roulette                                              |
| `05-guest-invite-lobby`                                              | Guest: "Ibai invited you", enter a name (no account)             |
| `06-guest-waiting-lobby` · `07-guest-lobby-people-joining`           | Guest lobby: waiting for the host, join ticker, viewer count     |
| `09-guest-game-spinning` · `11-guest-game-result`                    | Guest game: synchronized spin, result                            |
| `13`–`17-mobile-*`                                                   | Same guest flow on a phone (390 × 844)                           |
| `19-es-creator-menu-juegos` · `20-es-guest-invite` · `21-es-guest-…` | Spanish: **Juegos** menu, guest invite and lobby                 |
| `23-guest-ended`                                                     | Guest after the creator ends the roulette                        |
| `24`–`30-fx-*`                                                       | Effects: launch (rays, blur, bulbs), result reveal, host version |

The WAV is rendered offline from `apps/web/src/lib/live/roulette-sounds.ts`
(the code the pages play live): whoosh at launch, a tick per slot slowing
down with the wheel, suspense drums and a riser over the last 28 % of the
spin, then the win fanfare. Peak −1.3 dBFS, no clipping.
