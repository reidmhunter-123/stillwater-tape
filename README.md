# Stillwater Tape

An atmospheric, first-person **PS1 / dreamcore liminal sanctuary** built with **Three.js**, **custom GLSL shaders**, and **Web Audio API**, designed to live cleanly on a side monitor alongside your music while offering quiet tactile exploration and environmental storytelling.

## Scenes
- **01 · The Dark Lake & Cabin**: Walkable weathered wooden dock over dark rippling water, foggy pine cove, tactile fishing with 6 submerged Memory Relics that unlock adaptive Twin Peaks dream-jazz stems, and a hollow walkable timber cabin (unlocked with the **Rusted Brass Key #4**) featuring a crackling PS1 fireplace, window armchair, keepsake relic shelf, and Spotify-aware vintage radio.
- **02 · The Liminal Zen Garden**: Moonlit cedar courtyard with a live interactive `256×256` heightfield white-gravel bed you can rake with a 5-tine 3D wooden rake (`Click` to carve parallel grooves, `Right-Click / Q` to flip the rake and smooth flat), flickering carved stone Toro lanterns, wind chime, and rhythmic rocking bamboo fountain.
- **03 · Infinite Sunset Shore**: Endless east-west twilight shoreline with a custom melting sunset sky dome, crashing PS1 ocean foam waves, mirror-wet reflective sand, weathered pier pilings, sittable driftwood, glinting washed-up liminal curiosities, rolling surf audio, and flat-stone skipping across the waves.
- **04 · Midnight Snowbound Train Stop**: A snow-drifted timber platform under sodium-amber lamps with a frosted shelter, payphone, station bell, and footprints in fresh snow. Find the frosted ticket, then board the boardable moving vintage train and ride it through the winter pines (pull the stop cord to return).

## Pocket Tape Deck (`TAB`)
- **Location Scene Switcher**: Jump seamlessly between `01 LAKE`, `02 ZEN`, `03 SUNSET`, and `04 SNOW` without interrupting your music.
- **Music Sources**:
  - **Built-In Tapes**: 4 procedural dream-jazz / lo-fi moods (`Noir`, `Lo-Fi`, `Drone`, `Diner`) with clickable stem muting.
  - **Local Audio Files**: Load `.mp3` / `.wav` / `.ogg` tracks with an optional **Lo-Fi Tape FX** chain (analog warmth + dark spring reverb).
  - **Spotify Account Login**: Pure-frontend OAuth 2.0 (PKCE) + Spotify Web Playback SDK for full-length tracks, playlist selector, transport controls, and synced volume (requires Spotify Premium + a free Client ID; register the site's own origin as the Redirect URI, e.g. `http://127.0.0.1:5173/` locally or `https://stillwater-tape.vercel.app/` live. The deck shows the exact URI to use).
- **Multi-Monitor Companion Features**: Free your mouse anytime with `ESC` without pausing the scene, toggle **Ambient Camera Drift (`C`)**, hide HUD chrome (**Drift HUD `H`**), toggle **Fullscreen (`V`)**, and adjust retro PS1 render resolution (`200p` / `288p` / `400p`).

## Phones & Tablets
On touch-only devices the app switches to touch input automatically: drag on the left side of the screen to walk, drag on the right to look, and use the on-screen **HOLD** (cast / rake / skip), **USE** (interact), **TOOL** (equip), and **DECK** buttons.

## Architecture
- **Decoupled Input Layer (`src/input/`)**: Gameplay systems consume only normalized `InputState`, keeping `DesktopInputProvider` cleanly separated from future mobile `TouchInputProvider`.
- **Modular Scene Contract (`LiminalScene` in `src/core/types.ts`)**: Shared rendering, input, memory persistence, camera drift, and spatial audio across all scenes.

## Quick Start
```bash
npm install
npm run dev
```
Open `http://127.0.0.1:5173/` in your browser.

## Deployment
Hosted on Vercel at https://stillwater-tape.vercel.app. Every push to `main` deploys to production automatically, and pull requests get their own preview deployment.
