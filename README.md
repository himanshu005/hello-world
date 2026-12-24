# Snake 3D

A complete, self-contained **3D HTML5 Snake** game built with locally bundled **Three.js `0.188.0`**, vanilla HTML/CSS/ES modules, and procedural **Web Audio API** sound effects. It runs locally in any modern desktop or mobile browser with **zero external CDN, font, image, or audio dependencies**.

---

## Highlights

- **Zero external dependencies**: Three.js (`three.module.min.js` + `three.core.js`) is stored locally in `lib/`, textures are generated procedurally on `<canvas>`, icons and the favicon are inline SVGs, system fonts are used, and audio is synthesized via the Web Audio API.
- **Tactile 3D arena**: `20×20` dark-slate checkerboard board with subtle procedural mineral grain, elevated grid lines, brushed-bronze beveled border walls, brass corner pillars, pedestal depth, Hemisphere + shadow-casting Key + Rim lighting, and dynamic food point lights.
- **Responsive camera framing**: Dynamically frames the full arena for both landscape desktop and portrait mobile aspect ratios using bounding-box projection with a binary search, leaving clear vertical room for the top HUD and bottom mobile D-pad.
- **Smooth motion & game feel**: Fixed-timestep simulation ticks interpolated smoothly per animation frame, articulated emerald-to-jade snake segments linked with midpoint/corner joint spheres, a sculpted head with smooth yaw rotation and glossy eyes, eating pulse ripples, and 3D particle bursts.
- **Cross-platform controls**: Supports `Arrows` / `WASD`, full-screen touch swipes with a `28px` deadzone, and an optional toggleable translucent D-pad with a buffered turn queue that prevents 180° self-reversals on rapid double presses.
- **Persistent preferences & score**: High score, D-pad visibility override, and audio mute state are persisted in `localStorage` with safe `try/catch` fallbacks.

---

## Quick Start

Because the game uses native ES modules (`<script type="module">`), serve the directory over a local HTTP server instead of opening `index.html` directly via `file://`.

```bash
# Python 3
python3 -m http.server 8080 --bind 127.0.0.1
```

Then open `http://localhost:8080` in your browser (or use any static server such as `npx serve` or VS Code Live Server).

---

## Controls

| Action | Desktop | Mobile / Touch |
| :--- | :--- | :--- |
| Move | `Arrow Keys` or `W / A / S / D` | Swipe anywhere on the board (`28px` deadzone) or tap the on-screen D-Pad |
| Pause / Resume | `Space` or `P` | Pause button in the top HUD |
| Start / Restart | `Enter` (or click **Play** / **Play Again**) | Tap **Play** / **Play Again** |
| Mute / Unmute | `M` | Sound toggle button in the top HUD |
| Toggle D-Pad | D-Pad button in the top HUD | D-Pad button in the top HUD (auto-shown on coarse pointers or `<= 768px`) |

---

## Project Structure

```text
.
├── index.html              # Semantic HTML shell, inline SVG favicon, HUD, overlays, and D-pad
├── css/
│   └── style.css           # Vanilla CSS glassmorphism design system, safe-area mobile layout, touch locks
├── js/
│   ├── game.js             # Three.js renderer/scene, simulation loop, camera framing, collisions, UI binding
│   ├── controls.js         # Cross-platform input controller (keyboard, swipe, D-pad, buffered turn queue)
│   └── audio.js            # Procedural Web Audio API synthesizer with mute persistence
├── lib/
│   ├── three.module.min.js # Minified Three.js 0.188.0 ES module entry (~392 KB)
│   └── three.core.js       # Minified Three.js 0.188.0 core imported by three.module.min.js (~417 KB)
└── README.md               # Architecture, code flow, and configuration reference
```

> **Why are there two files in `lib/`?**
> Starting in modern Three.js releases (including `0.188.0`), `three.module.min.js` imports `./three.core.js` via a relative ES module specifier. Both minified files are stored side by side in `lib/` so the relative import resolves locally with zero edits to the library bundle and zero CDN requests.

---

## Architecture & Code Flow

### Module Dependency Flow

```mermaid
flowchart LR
    HTML["index.html"] --> CSS["css/style.css"]
    HTML --> Game["js/game.js (SnakeGame)"]
    Game --> Three["lib/three.module.min.js"]
    Three --> Core["lib/three.core.js"]
    Game --> Controls["js/controls.js (InputController)"]
    Game --> Audio["js/audio.js (SoundEngine)"]
    Controls -. "queued turns, pause, confirm, mute" .-> Game
    Game -. "SFX triggers" .-> Audio
```

### Game State Machine

`SnakeGame` tracks state in `this.state` and mirrors it to `document.documentElement.dataset.gameState`:

```mermaid
stateDiagram-v2
    [*] --> menu
    menu --> playing: "Play button / Enter"
    playing --> paused: "Space / P / Pause button / tab hidden"
    paused --> playing: "Space / P / Resume button"
    paused --> playing: "Restart button"
    playing --> gameover: "Wall or self collision"
    gameover --> playing: "Play Again button / Enter"
```

### Frame & Simulation Loop

On every `requestAnimationFrame`, `SnakeGame._loop(nowMs)` separates **fixed-timestep game logic** from **smooth per-frame rendering**:

```mermaid
sequenceDiagram
    participant User as "Player Input"
    participant Ctrl as "InputController"
    participant Loop as "SnakeGame._loop()"
    participant Sim as "_stepSimulation()"
    participant Scene as "Three.js Renderer"

    User->>Ctrl: "Key / Swipe / D-Pad"
    Ctrl->>Ctrl: "Validate against last queued dir (max 2)"
    Ctrl-->>Loop: "onTurnAccepted() -> audio.playTurn()"
    loop Every animation frame
        Loop->>Loop: "Clamp dt <= 0.05s, tick toast/pulse/bonus timer"
        alt state === "playing" and accumulator >= tickInterval
            Loop->>Sim: "Consume 1 queued direction"
            Sim->>Sim: "Check wall & self collision (vacating tail allowed)"
            Sim->>Sim: "Shift segments, handle food/bonus/level-up"
        end
        Loop->>Loop: "alpha = clamp(accumulator / tickInterval, 0, 1)"
        Loop->>Scene: "Interpolate snake, animate food/particles/camera"
        Scene-->>User: "renderer.render(scene, camera)"
    end
```

---

## Detailed Module Breakdown

### 1. `index.html` — Shell & UI Markup

- Locks mobile zoom and respects device cutouts with `user-scalable=no, viewport-fit=cover`.
- Embeds an inline SVG favicon via `data:image/svg+xml` so browsers never emit a missing `/favicon.ico` 404 error.
- Layers a full-bleed `<canvas id="gameCanvas">` behind minimal overlay regions:
  - `#hud`: Single top row displaying Score (`#scoreValue`), Best (`#bestValue`), Level (`#levelValue`) with speed fill bar (`#speedFill`), and icon buttons for D-Pad toggle (`#dpadToggleBtn`), Mute (`#muteBtn`), and Pause (`#pauseBtn`).
  - `#toast`: Non-blocking banner for `+50 Bonus` and `Level N` events.
  - `#startOverlay`: Title, **Play** button (`#playBtn`), and compact Desktop/Touch control legend.
  - `#pauseOverlay`: **Resume** (`#resumeBtn`) and **Restart** (`#pauseRestartBtn`) actions.
  - `#gameOverOverlay`: Crash reason, Final Score, Best Score, optional `New Best Score` indicator, Length, Level, and **Play Again** (`#playAgainBtn`).
  - `#dpad`: Four directional buttons (`data-dir="up|down|left|right"`) arranged in a 3×3 CSS grid.
  - `#webglFallback`: Graceful fallback card if WebGL initialization fails.
- Boots the game via `<script type="module" src="./js/game.js"></script>`.

### 2. `css/style.css` — Responsive Glassmorphism & Touch Styling

- Uses HSL custom properties for cohesive dark-slate surfaces, frosted glass (`backdrop-filter: blur(14px)`), neutral hairline borders, and jade/gold/coral accents.
- Prevents unwanted mobile scrolling, text selection, and pull-to-refresh via `height: 100dvh`, `overflow: hidden`, `overscroll-behavior: none`, `touch-action: none`, and `user-select: none`.
- Uses `font-variant-numeric: tabular-nums` so counters never jitter horizontally as digits change.
- Includes responsive breakpoints (`<= 600px`, `<= 360px`, and short mobile viewports `<= 680px` height) so the top HUD stays on a single unclipped row and the translucent D-pad uses comfortable touch targets (`48–58px`) anchored above `env(safe-area-inset-bottom)`.
- Honors `prefers-reduced-motion` by disabling CSS transitions and keyframe fades.

### 3. `js/audio.js` — Procedural Web Audio (`SoundEngine`)

- Lazily constructs `AudioContext` on the first user gesture (`unlock()`) and calls `ctx.resume()` if suspended, avoiding browser autoplay blocks.
- Generates a reusable `0.35s` white-noise buffer once for filtered crunch effects.
- Helper `_playTone()` schedules short oscillator voices with attack/exponential-decay gain envelopes and optional pitch ramps.
- Synthesized sound effects:
  - `playClick()`: Short triangle UI tap.
  - `playStart()`: Rising three-note chord when starting/restarting a round.
  - `playTurn()`: Subtle ceramic click (throttled to `>= 45ms` with slight pitch jitter).
  - `playEat(comboIndex)`: Dual-harmonic marimba-like pluck stepping up in pitch across consecutive pickups.
  - `playBonus()`: Four-note shimmering golden arpeggio.
  - `playLevelUp()`: Warm four-note ascending triad fanfare.
  - `playCrash()`: Low sawtooth + sine pitch-dropping thud layered with low-pass filtered noise.
- Persists mute state under `snake3d_muted`.

### 4. `js/controls.js` — Cross-Platform Input (`InputController`)

- **Direction queue (`enqueueDirection` / `consumeNextDirection`)**: Maintains a FIFO queue of up to `2` pending turns (`maxQueueLength = 2`). Each new input is checked against the *last queued* direction (or active movement direction if the queue is empty):
  - Rejects duplicate directions and direct 180° opposites.
  - Allows rapid valid cornering (e.g., while moving `Right`, tapping `Up` then `Left` cleanly executes `Up` on tick N and `Left` on tick N+1 without allowing a suicidal `Right -> Left` reversal).
- **Keyboard (`_handleKeyDown`)**: Maps `Arrow*` and `WASD` (using both `event.code` and `event.key`), blocks browser scrolling on arrow keys and `Space`, ignores held auto-repeat events, skips `Enter` when a `<button>` has focus (preventing double triggers), and wires `Space`/`P` pause and `M` mute.
- **Swipe detection (`_handleTouchStart` / `_handleTouchMove` / `_handleTouchEnd`)**: Tracks a single active touch identifier across the game stage, ignores touches originating inside `.hud`, `.overlay`, `.dpad`, or `<button>` elements, calls `event.preventDefault()` during drags to block pull-to-refresh, and resolves the dominant axis (`|dx| >= |dy|`) once movement reaches `deadzone` (`28px` default).
- **D-pad (`_handleDpadDown` / `_handleDpadUp`)**: Uses `pointerdown` / `pointerup` / `pointercancel` / `pointerleave` with an `.is-active` visual press class and suppresses context menus for instantaneous mobile response.
- Includes `destroy()` to detach all listeners cleanly.

### 5. `js/game.js` — 3D Engine & Gameplay (`SnakeGame`)

#### Rendering, Procedural Textures & Lighting
- `_initRenderer()` configures `WebGLRenderer` with `antialias: true`, `devicePixelRatio` clamped to `<= 2`, `SRGBColorSpace`, `ACESFilmicToneMapping` (exposure `1.12`), `PCFShadowMap`, matching dark-slate background + `FogExp2`, and a `webglcontextlost` listener that pauses cleanly during gameplay.
- `createBoardTexture()` draws a `1024×1024` `20×20` radial-shaded checkerboard on an offscreen canvas with subtle recessed tile bevels and deterministic mineral grain.
- `createBrushedBronzeTexture()` generates a warm horizontal brushed-metal texture for the four raised border walls.
- `createRoundedBoxGeometry()` extrudes rounded beveled shapes for the walls, corner pillars, brass perimeter inlay, snake head/snout, and body segments.
- `_buildScene()` sets up a three-light studio rig (`HemisphereLight`, shadow-casting `2048×2048` key `DirectionalLight` tightly fitted to the board, cool rim `DirectionalLight`) plus dynamic `PointLight` emitters attached to active collectibles.

#### Aspect-Aware Camera Framing
- `_updateCameraFraming()` defines the 8 outer corners of the `20×20` board plus raised border walls (`±OUTER_HALF`) and computes usable NDC bounds excluding the top HUD height and bottom D-pad reserve (or `52px` margin on desktop).
- Runs a 16-iteration binary search over camera distance along a `56°` downward pitch (`CAMERA_FOV = 42°`) so all 8 corners fit inside both horizontal and vertical margins on any viewport (ultrawide, desktop `1280×800`, portrait phone `390×844`, and orientation changes).
- Shifts `cameraTarget.z` positively when the bottom D-pad is visible so the board floats centered in the open region between the HUD and D-pad.
- `_updateCameraAnimation()` adds subtle ambient drift on the Start screen and damped impact shake on crash (both skipped when `prefers-reduced-motion` is enabled).

#### Snake Body, Interpolation & Collision Logic
- Each segment stores `{ x, z, prevX, prevZ }`.
- `_stepSimulation()` checks wall bounds (`0..19`) and self-collision. On non-growth ticks, the tail cell about to be vacated is excluded from self-collision checks, matching classic arcade Snake rules.
- When eating food or bonus food, a new tail segment is appended at the previous tail coordinate so growth never pops.
- `_updateSnakeVisuals(alpha, timeSec)` linearly interpolates every segment between `prev` and `curr`, pivots the head yaw smoothly via `lerpAngle()`, triggers a subtle forked tongue flicker near food, ripples a brief scale wave backward after eating, and keeps connecting joint spheres visible on both straightaways (midpoint) and 90° bends (corner vertex) so segments never gap apart.

#### Collectibles, Shader Countdown Ring & Particles
- **Standard Food**: Floating, rotating coral-ruby faceted octahedron with jade stem/leaf, grounded halo ring, and local point light. Spawns strictly from `_getFreeCells()` so it never overlaps the snake or bonus orb.
- **Bonus Golden Food**: Spawns every `5` standard apples (`BONUS_EVERY_N_APPLES = 5`) on a separate free cell as a rotating metallic gold icosahedron with an orbiting torus halo and a custom GLSL `ShaderMaterial` radial countdown ring (`createCountdownRingMaterial()`) on the tile floor. Lifetime scales down from `9.2s` at Level 1 to a `6.2s` minimum, pulsing in the final `2.5s`.
- **Particles (`_spawnBurst` / `_updateParticles`)**: Gravity-driven rotating octahedron bursts on food pickup, bonus pickup, and crash. Materials are cached per color hex to avoid reallocating GPU materials on each burst.

#### State, Lifecycle & D-Pad Auto-Visibility
- `_bindUIEvents()` handles Play / Play Again / Resume / Restart / Pause / Mute / D-Pad toggle, viewport `resize` / `orientationchange`, and `visibilitychange` (auto-pausing when the tab is hidden mid-game).
- If the user has not manually toggled the D-pad, `_shouldAutoShowDpad()` automatically shows it on coarse-pointer devices or viewports `<= 768px` wide and hides it on wider desktop windows—including dynamically during window resizes.

---

## Gameplay Constants & Progression

| Constant | Value | Purpose |
| :--- | :--- | :--- |
| `GRID_SIZE` | `20` | `20×20` playable grid cells (`0..19` on X and Z) |
| `TILE_SIZE` | `1` | World units per tile |
| `WALL_THICKNESS` / `WALL_HEIGHT` | `0.68` / `0.72` | Raised beveled border dimensions |
| `POINTS_STANDARD` | `10` | Score awarded per coral gem |
| `POINTS_BONUS` | `50` | Score awarded per golden bonus orb |
| `BONUS_EVERY_N_APPLES` | `5` | Standard pickups required to spawn a bonus orb |
| `POINTS_PER_LEVEL` | `50` | Score threshold per level increase |
| `MAX_LEVEL` | `12` | Level cap for speed progression and HUD bar |
| `BASE_TICK_SEC` | `0.172s` | Step duration at Level 1 |
| `TICK_STEP_SEC` | `0.0095s` | Step duration reduction per level |
| `MIN_TICK_SEC` | `0.068s` | Minimum step duration (fastest speed) |
| `CAMERA_FOV` / `CAMERA_PITCH_RAD` | `42°` / `56°` | Perspective camera FOV and downward tilt angle |
| `deadzone` (`controls.js`) | `28px` | Minimum swipe distance before turning |
| `maxQueueLength` (`controls.js`) | `2` | Maximum buffered directional turns |

---

## Local Storage Keys

| Key | Values | Purpose |
| :--- | :--- | :--- |
| `snake3d_high_score` | Non-negative integer string | Persisted best score across sessions |
| `snake3d_dpad_pref` | `'1'` or `'0'` (unset = auto) | Manual on-screen D-pad visibility override |
| `snake3d_muted` | `'1'` or `'0'` | Persisted Web Audio mute state |

---

## Customization Notes

- **Grid size or speed curve**: Edit `GRID_SIZE`, `BASE_TICK_SEC`, `TICK_STEP_SEC`, `MIN_TICK_SEC`, and `POINTS_PER_LEVEL` at the top of `js/game.js`.
- **Swipe sensitivity**: Adjust `deadzone` passed to `new InputController({ ... })` inside `SnakeGame._initControls()` (minimum clamped to `12px` by `setDeadzone()`).
- **Theme / palette**: UI glass surfaces and accents live in `:root` variables in `css/style.css`; 3D colors, lighting, and procedural tile/wall textures live in `createBoardTexture()`, `createBrushedBronzeTexture()`, `_buildScene()`, `_buildSnakeHead()`, and `_buildFoodObjects()` in `js/game.js`.
- **Upgrading Three.js**: Replace `lib/three.module.min.js` and `lib/three.core.js` with matching minified builds from the same Three.js release (verify any relative `from"./..."` import inside `three.module.min.js` matches the filename in `lib/`).
