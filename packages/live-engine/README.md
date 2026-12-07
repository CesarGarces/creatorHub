# @creator-hub/live-engine

Real-time engine for live games that creators run on stream. First game:
**Live Roulette**. A creator (the `host`) configures a wheel in the platform,
shares a secure link, and any number of viewers with no account watch the
wheel spin and land in real time, on the same frame.

This package is **step 1**: the engine, the wire contract and the tests. The
NestJS module (REST and the `/live` namespace) and the web pages (Games menu,
host configuration, full-screen guest view) plug into it in step 2 (see
[Integration plan](#11-integration-plan-step-2)).

```
pnpm --filter @creator-hub/live-engine test        # 234 tests (Vitest)
pnpm --filter @creator-hub/live-engine typecheck   # src + tests
```

---

## 1. Where it sits

It's a modular monolith (ARCHITECTURE.md §1, §15 Phase 1). There's no new
service: the engine runs inside the API process, next to the existing
`AppGateway`, on its own Socket.IO namespace.

```
 apps/web  (Next.js)                                  apps/api  (NestJS)
 ┌───────────────────────────────────┐               ┌──────────────────────────────────────┐
 │ /games            Games menu      │  REST (JWT)   │ LiveModule (step 2)                  │
 │ /games/roulette   host config ────┼──────────────▶│  POST /live/roulettes → createRoom() │
 │   colors | text (+ slot)          │               │  POST /live/roulettes/:id/host-token │
 │ host panel / OBS overlay ─┐       │               │  DELETE /live/roulettes/:id          │
 │                           │       │               │                                      │
 │ /live/[roomId]#t=…        │       │  Socket.IO    │  io.of("/live")  ◀── no JWT needed   │
 │ full-screen guest view ───┼───────┼──────────────▶│  attachLiveNamespace(nsp, engine)    │
 └───────────────────────────┼───────┘  /live        │            │                         │
                             │                       │            ▼                         │
   @creator-hub/live-engine/client                   │  @creator-hub/live-engine            │
   (wheel layout, spin math, clock                   │  createLiveEngine()                  │
    sync, client reducer, protocol)                  │   ├─ machine/ (pure)                 │
                                                     │   ├─ runtime/ (rooms, presence…)     │
                                                     │   └─ onDomainEvent → Redis (§7)      │
                                                     └──────────────────────────────────────┘
```

Viewers have no platform account, and the existing `AppGateway` drops every
socket without a JWT. That's why live traffic uses a **separate namespace,
`/live`**, with its own capability tokens.

## 2. State machine

`src/machine/roulette-machine.ts` is pure and deterministic:
`transition(state, event, ctx) → { state', effects[] } | error`. It does no
I/O and never reads the clock or `Math.random`. Time, randomness and ids all
come in through `ctx`, so the same inputs always give the same output, and a
session can be replayed from its event log (this is tested).

It keeps the shape of the platform's tool-job machine
(`IDLE → GENERATING → REVEALING → READY`):

```
              SPIN (host)                SETTLE (system, at endsAt)
   ┌──────┐ ─────────────▶ ┌──────────┐ ──────────────────────────▶ ┌────────┐
   │ IDLE │                │ SPINNING │                             │ RESULT │
   └──────┘ ◀───────────── └──────────┘ ◀────────────────────────── └────────┘
    ▲  │    UPDATE_CONFIG (host)                  SPIN (host, "spin again") │
    │  └──────────┐                                                         │
    └─────────────┴──────────── RESET / UPDATE_CONFIG (host) ───────────────┘

   IDLE | SPINNING | RESULT ── CLOSE (host | system) ──▶ CLOSED   (terminal)
```

| From \ Event | SPIN     | SETTLE | RESET | UPDATE_CONFIG | CLOSE  |
| ------------ | -------- | ------ | ----- | ------------- | ------ |
| IDLE         | SPINNING | ✗      | ✗     | IDLE          | CLOSED |
| SPINNING     | ✗        | RESULT | ✗     | ✗             | CLOSED |
| RESULT       | SPINNING | ✗      | IDLE  | IDLE          | CLOSED |
| CLOSED       | ✗        | ✗      | ✗     | ✗             | ✗      |

`✗` gives `INVALID_TRANSITION` (or `ROOM_CLOSED` from CLOSED). The table is
**data** (`TRANSITIONS`), and the test suite walks all 20 (phase × event)
pairs against it.

| Event         | Actors         | Notes                                                                                                                   |
| ------------- | -------------- | ----------------------------------------------------------------------------------------------------------------------- |
| SPIN          | host           | Draws the whole `SpinPlan` (winner, landing point, turns, `startsAt`, duration) with a CSPRNG.                          |
| SETTLE        | system (timer) | Refused if `now < startsAt + duration`: the result is never revealed before the wheel stops. Stale `spinId` is ignored. |
| RESET         | host           | Clears the result, keeps the wheel's resting angle.                                                                     |
| UPDATE_CONFIG | host           | Only when the wheel is still. Bumps `configVersion`.                                                                    |
| CLOSE         | host, system   | Host: `host_closed`. System: `expired` / `host_timeout`. Neither can claim the other's reason.                          |

Viewers can raise **no** event. The engine checks the connection's role
first, and the machine checks the actor again (defense in depth).

Effects (`SPIN_STARTED`, `SCHEDULE_SETTLE`, `SPIN_SETTLED`, `CONFIG_UPDATED`,
`RESET`, `CLOSED`) describe what happened. The runtime turns them into
broadcasts, timers and domain events.

## 3. Data model

```ts
LiveHost        { id, displayName, avatarUrl? }           // platform user (JWT-verified by the API)

RouletteConfigInput                                       // untrusted (form / REST / socket)
  | { mode: "colors", colors: (hex | { color, label? })[], title?, spinDurationMs? }
  | { mode: "text",   slots:  (text | { text, color? })[], title?, spinDurationMs? }

RouletteConfig  { mode, title, segments: RouletteSegment[], spinDurationMs }   // normalized
RouletteSegment { id: "seg-<i>", label, color: "#rrggbb" }

SpinPlan        { spinId, configVersion, segmentCount, winningIndex,
                  fromRotation, toRotation, startsAt, durationMs, easing }
SpinResult      { spinId, winningIndex, segment, rotation, settledAt }
RouletteGameState { phase, config, configVersion, rotation, spin, lastResult,
                    spinCount, closedReason, version /* = broadcast seq */ }
```

`validateRouletteConfig(unknown)` is the single gate for the REST DTO, the
socket command and the host's form. It reports every issue with a path
(`slots[3]`, `colors[1]`) so the form can highlight the exact input.

- **Colors mode:** each picked color becomes a segment. Repeats are allowed
  (red/black/red/black). Neighbours with the same color only produce an
  `ADJACENT_SAME_COLOR` warning.
- **Text mode:** dynamic `+` slots with **no product cap**. Colors are assigned
  from the design-system palette so no two neighbours match, including
  last-to-first around the circle. A slot may set its own color.
- **Limits** (`ROULETTE_LIMITS`): 2 to 1,000 segments, 80 characters per
  label, spin 2 to 20 s (default 6 s). 1,000 is a safety ceiling against
  abusive payloads, not a product limit. It's checked before any item is
  read, so a 10M-item payload costs O(1).
- **Sanitizing:** NFC/NFKC normalization. Control and format characters
  (zero-width, bidi overrides) are removed, except the ZWJ used by emoji.
  Whitespace is collapsed and invisible-only text is rejected.

**Wheel layout** (`computeWheelLayout(config, { diameter })`): equal slices
of `360/n`, with labels sized from the arc width. Labels are truncated with
`…` and hidden below 9 px (for example 1,000 slots on a phone). The same
150-slot wheel can show labels on a 1,800 px OBS overlay and hide them on a
320 px phone. Each slice gets the label color with the best WCAG contrast,
and `segmentPath()` builds the SVG slices. The function is pure and shared,
so the host preview, the OBS overlay and every viewer render the same wheel.

## 4. Secure link and session rules

`createRoom()` returns:

```
shareUrl  = https://<web>/live/<roomId>#t=<joinToken>    → the audience
hostToken = <host capability>                             → only the creator's screens
```

| Token    | Holder               | Grants                                                           | Lifetime               |
| -------- | -------------------- | ---------------------------------------------------------------- | ---------------------- |
| `join`   | anyone with the link | join **one room** as a viewer (name required)                    | room TTL, link version |
| `host`   | the creator          | control rights. Minted only after the API verified the JWT       | room TTL               |
| `viewer` | a guest who joined   | reconnect as the same person (id and **signed** name), no prompt | room TTL               |

- The format is `base64url(claims).base64url(HMAC-SHA256)`, compared with
  `timingSafeEqual` and capped at 1 KB before any work.
- Several secrets can be configured: the first signs and all of them verify,
  so keys rotate without logging anyone out.
- `typ` is inside the signed claims, so a join link can never be used as
  host rights.
- Room ids are 128-bit random (base64url, 22 characters).
- The token lives in the URL **fragment** (`#t=`), which browsers never send
  to servers, logs or `Referer` headers.
- **Rotate link** (host) bumps the link version. Old links get
  `LINK_REVOKED` and the audience already in the room stays. The new link is
  sent only to host connections.
- **Names:** 1 to 32 characters after sanitizing, NFKC-folded (`Ｉｂａｉ` →
  `Ibai`). The host's display name and staff words (`host`, `admin`, `mod`…)
  are reserved in any case or width. Duplicate names between viewers are fine,
  because viewers are identified by their server-issued id.
- A room closes on `host_closed`, after 12 h (`expired`), or after 30 min
  with no host connection (`host_timeout`). A closed room answers
  `ROOM_CLOSED` for 10 min, then `ROOM_NOT_FOUND`.

## 5. Permission boundaries

The role is bound to the connection **at handshake, from a verified token**.
It's never read from a payload: `{ type: "spin", role: "host" }` from a viewer
is still `FORBIDDEN`.

| Command             | host | viewer |
| ------------------- | :--: | :----: |
| `spin`              |  ✓   |   ✗    |
| `reset`             |  ✓   |   ✗    |
| `update_config`     |  ✓   |   ✗    |
| `close`             |  ✓   |   ✗    |
| `rotate_link`       |  ✓   |   ✗    |
| `list_participants` |  ✓   |   ✗    |
| `resync`            |  ✓   |   ✓    |

After `maxViolations` (5) forbidden commands, the connection is dropped
(`policy_violation`). The host may have several screens (control panel, OBS
browser source, phone). Beyond `maxHostConnections` (5), the oldest one is
replaced, so the creator is never locked out.

## 6. Wire protocol (`/live` namespace)

```ts
io(`${API}/live`, { transports: ["websocket"], auth: { token, name } }); // first join
io(`${API}/live`, {
  transports: ["websocket"],
  auth: { viewerToken, knownConfigVersion },
}); // reconnect
io(`${API}/live`, { transports: ["websocket"], auth: { token: hostToken } }); // host
```

A refusal arrives as `connect_error` with `err.data = { code, message, retryAfterMs? }`.

| Server → client       | Class              | Payload                                                                    |
| --------------------- | ------------------ | -------------------------------------------------------------------------- |
| `live:snapshot`       | state (per socket) | full room state + `you` + `seq`                                            |
| `live:spin_started`   | state, reliable    | `{ seq, plan }`                                                            |
| `live:spin_result`    | state, reliable    | `{ seq, result }`                                                          |
| `live:config_updated` | state, reliable    | `{ seq, config, configVersion, rotation }`                                 |
| `live:reset`          | state, reliable    | `{ seq }`                                                                  |
| `live:closed`         | state, reliable    | `{ seq, reason }`                                                          |
| `live:presence`       | volatile           | `{ viewers, hostOnline, joined[≤20], joinedOverflow, left }`               |
| `live:link_rotated`   | hosts only         | `{ shareUrl, joinToken, linkVersion }`                                     |
| `live:kicked`         | before a close     | `{ reason: replaced \| room_closed \| policy_violation \| slow_consumer }` |

Client → server: `live:command` (with ack: `{ ok, value } | { ok: false, error }`)
and `live:time` (`t0 → { t0, serverTime }`). Commands can carry a `commandId`:
a retry with the same id gets the original answer and is **not applied
twice** (the last 64 per room are kept).

## 7. Deterministic sync: the same outcome, no drift

1. **One draw, on the server.** `SPIN` draws the full `SpinPlan` with
   `crypto.randomInt`, which is exactly uniform with no modulo bias (χ²-tested).
   The winner never depends on a client.
2. **Clients render a pure function**, not a simulation:
   `rotationAt(plan, serverNow)` (ease-out-quart). The same plan and server
   time always give the same angle, on every screen and at every frame rate.
3. **A common start.** `startsAt = now + 500 ms` (lead-in), so every client
   with less than 500 ms of latency starts on the same server instant.
4. **Server time on each client.** `createClockSync()` takes NTP-style
   `live:time` samples and keeps the lowest-RTT one. The error is at most
   RTT/2 of that sample.
5. **Late joiners.** The snapshot carries the running plan, so
   `rotationAt(plan, serverNow)` puts a viewer who opens the link mid-spin
   straight onto the right frame.
6. **Exact landing.** Each plan lands 15 to 85 % into the winning slice,
   never on a border. Tests check that `segmentIndexAtRotation(toRotation) ===
winningIndex` for 3,000 plans from 2 to 1,000 slots.
7. **No early reveal.** The result is broadcast at `startsAt + duration`,
   checked against the server clock (a timer firing early is re-armed).
8. **Ordering.** State events carry a gap-free per-room `seq`.
   `applyServerMessage()` (client reducer) applies `seq = last + 1`, drops
   duplicates, and returns `needsResync` on a gap, which triggers a `resync`
   snapshot. One test replays a whole session through the reducer and checks
   that it ends equal to a fresh snapshot.

The spin plan includes the final angle, which is required for drift-free
animation. A viewer inspecting network traffic could therefore learn the
outcome about 6 s early. Nobody can influence it. If spoilers ever matter,
the path is a two-phase plan that sends the landing only for the last second
of deceleration.

## 8. Concurrency and high traffic

**Single writer per room without locks.** Every mutation (connect, command,
timer, disconnect) runs synchronously inside one event-loop turn, with no
`await` between reading and writing a room. Commands can't interleave, so ten
simultaneous spin clicks produce exactly one spin (tested in-process and over
real sockets). Slow side effects (domain events, persistence) run after the
commit.

**Bursts of joins and leaves**

| Mechanism                      | Effect                                                                                                                                                                                                  |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| O(1) bookkeeping               | Maps and counters. A 10,000-join burst (token checks and signing included) takes well under a second in the load suite.                                                                                 |
| Coalesced presence             | One volatile `live:presence` per room per `presenceFlushMs` (500 ms), whatever the traffic: 10,000 joins → **1** message per viewer, not 10,000. A join and leave inside one window is never announced. |
| Reconnect grace (20 s)         | A dropped viewer keeps their seat and identity, so a network blip never shows as leave + join. A 3,000-viewer blip-and-return produces 0 presence messages.                                             |
| Grace FIFO, one timer per room | Everyone gets the same grace, so drop order equals expiry order. An insertion-ordered `Map` is the queue. 5,000 simultaneous drops add at most 2 timers (tested).                                       |
| Intentional leave              | Closing the tab (`client namespace disconnect`) frees the seat immediately.                                                                                                                             |
| Second tab / reconnect         | The same viewer token takes over (`replaced`). One person holds one seat.                                                                                                                               |

**Admission control** (token buckets, memory-bounded):

- 20 attempts per IP (burst), refilling at 2/s.
- 2,000 per process (burst), refilling at 1,000/s.
- Invalid tokens spend the same budget, so there's no free brute force.
- The host is never throttled out of their own room.
- Refusals carry `retryAfterMs`. `reconnectDelay()` applies exponential
  backoff with **full jitter** above that floor, which turns a 10k-viewer
  reconnect storm into a uniform trickle (tested).

**Backpressure**

- State events are reliable and rare (a few per spin). Presence is
  `volatile`, so Socket.IO skips sockets that can't take it, and the next
  message repairs the count.
- A periodic sweep kicks sockets whose outgoing buffer exceeds 256 packets
  (`slow_consumer`). They reconnect and get **one** snapshot instead of an
  unbounded backlog in server memory.
- Broadcasts go through Socket.IO rooms, so a packet is encoded once per
  broadcast.
- `perMessageDeflate` is off (small payloads to thousands of sockets).
- With `knownConfigVersion`, reconnecting clients skip the config in the
  snapshot (about 55 KB for 1,000 typical slots). A reconnect storm
  then costs small snapshots only.

**Limits** (`DEFAULT_LIVE_LIMITS`, all overridable): 25,000 viewers per room,
3 live roulettes per host, 5 host screens, 20 commands burst (10/s) per
connection, 12 h room TTL.

**Scaling beyond one process.** This step targets ARCHITECTURE.md §15 Phase 1:
one API process owns its rooms in memory. The seams for Phase 2 are already
in place:

- game state is plain JSON and transitions are pure, so a Redis snapshot
  after each commit and rehydration on boot are straightforward;
- the transport is an interface, so `@socket.io/redis-adapter` fans out
  broadcasts across replicas;
- room ownership would be a Redis lease (`SET live:owner:<room> NX PX`), with
  commands forwarded to the owner over domain events (the §14i pattern).

**Known limitation:** until that Redis snapshot exists, an API restart or
deploy ends live roulettes. Clients would reconnect and get `ROOM_NOT_FOUND`.

## 9. File structure

```
packages/live-engine/
├── src/
│   ├── index.ts                  server entry (everything)
│   ├── client.ts                 browser-safe entry → "@creator-hub/live-engine/client"
│   ├── shared/                   pure, no Node APIs (web + server)
│   │   ├── constants.ts          limits and timings
│   │   ├── errors.ts             error codes, Result<T>
│   │   ├── roulette-config.ts    colors | text modes, validateRouletteConfig()
│   │   ├── participant-name.ts   guest name rules
│   │   ├── text.ts · color.ts    sanitizing · palette, WCAG contrast
│   │   ├── spin-math.ts          SpinPlan, rotationAt(), landing geometry
│   │   ├── wheel-layout.ts       segment proportions and label policy, SVG paths
│   │   ├── protocol.ts           events, commands, permissions, payloads
│   │   ├── client-state.ts       client reducer (seq ordering, resync)
│   │   ├── clock-sync.ts         server-time estimation
│   │   ├── backoff.ts            reconnect delay with full jitter
│   │   └── random.ts             RandomSource seam + seeded PRNG (tests)
│   ├── machine/roulette-machine.ts   pure state machine
│   ├── security/tokens.ts · ids.ts   HMAC capability tokens · CSPRNG ids and draws
│   ├── runtime/
│   │   ├── live-engine.ts        createLiveEngine(): rooms, admission, presence, timers
│   │   ├── rate-limiter.ts       token buckets
│   │   └── transport.ts          LiveTransport seam
│   ├── transports/socket-io.ts   attachLiveNamespace() + recommended server options
│   └── __tests__/                Vitest suites (describe/it, factory helpers, no classes)
```

## 10. Tests

| Suite                        | Covers                                                                                                                                                                               |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `roulette-machine.spec`      | All 20 (phase × event) pairs against the table, actor × event permissions, early or stale settle, determinism, event-log replay                                                      |
| `roulette-config.spec`       | Both modes, 2 to 1,000 slots, neighbour colors with wrap-around, O(1) rejection of huge lists, sanitizing, error paths                                                               |
| `spin-math.spec`             | Landing exactness (3,000 plans), border margins, turns, pure `rotationAt`, χ² fairness of the CSPRNG                                                                                 |
| `wheel-layout.spec`          | Proportions for 2 to 1,000 slots, monotonic label sizing, hiding and truncation, contrast, SVG paths                                                                                 |
| `tokens.spec`                | Round trips, type confusion, tampering, foreign keys, expiry, key rotation, malformed input                                                                                          |
| `participant-name.spec`      | Normalization, invisible names, length, host and staff impersonation, bidi tricks                                                                                                    |
| `client-sync.spec`           | Reducer ordering (dupes, gaps, snapshots), clock sync, jittered backoff, token buckets                                                                                               |
| `live-engine.spec`           | Host and viewer flows, link rotation, identity resume, viewer read-only for every command, spin sync, idempotency, lifecycle timers                                                  |
| `live-engine.load.spec`      | 10k-join burst → 1 presence message, 20k spread joins, 5k mass exit, reconnect storm, flapping, **20k random ops vs a reference model**, admission control, capacity                 |
| `socket-io.integration.spec` | Real server and 200 real clients: handshake errors, concurrent joins, identical plan and result everywhere, double-click, mass exit, mid-spin join, close, second tab, slow consumer |

Timing-sensitive assertions are written as invariants (for example "≤ 1
presence message per flush window"), so they hold on a loaded CI runner.

## 11. Integration (step 2)

Done:

- **API** `apps/api/src/modules/live/`: `LiveModule` provides the engine
  (`LIVE_TOKEN_SECRETS`, `FRONTEND_URL`, domain events → `DomainEventPublisher`).
  - `LiveController` (JWT): create, host token (+ current share link), close.
  - `LivePublicController`: `POST /live/peek` for the invite screen
    (`engine.peek`, valid links only).
  - `LiveGateway` binds `/live` with `attachLiveNamespace`.
- **Web**:
  - Sidebar **Games** → `/games`.
  - `/games/roulette` (configuration form with live preview).
  - `/games/roulette/[roomId]` (host panel).
  - `/live/[roomId]` (full-screen guest view, outside the app shell).
  - Shared `RouletteWheel` and `useLiveRoom`; messages in `i18n/messages/{en,es,pt}/games.ts`.
  - Screens in `design/live-roulette/`.

Next:

- Redis snapshot and rehydration (see §8).
- Register a `stream-games` tool manifest (§3, §16).
- Decide billing, history and two-phase plans.
