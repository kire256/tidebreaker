# Tidebreaker: Raid on the Cinder Reach

An original 3D helicopter raid game for the browser (TypeScript + three.js + Web Audio + Web Speech).
Inspired by the structure of 1980s helicopter bombing games: carrier-launched gunship, limited lives,
a living bay economy that builds up over time, foundries to destroy, a dreadnought assembled in a
drydock that sails for your carrier, and bombers that eventually raid it.

## Run
    npm install
    npm run dev            # local dev server
    npm run build          # dist/ (multi-file)
    npm run build:single   # dist-single/index.html (one self-contained file, open directly)
    npm run build:test     # dist-test/index.html (the same, with the Debug panel)

Standalone desktop: wrap `dist/` with Electron or Tauri (not set up yet). Android: see the Play Store plan (Capacitor recommended).

## Controls
- **Keyboard:** WASD / arrows move · Space or J fire · B, K, X or Shift bomb · F or L flares · E or Q turbo · C camera · P/Esc pause · M mute
- **Gamepad:** left stick flies, right stick aims · A/RT/RB fire · B bomb · LB/LT flares · X or L3 turbo · Y camera · Start pause · menus with d-pad, A, B
- **Touch:** left half flies, right half aims and auto-fires · TURBO / FLARE / BOMB buttons under the minimap

## Features
Toroidal (wrap-around) 5400-unit map rendered seamlessly across the edges · carrier steaming north up a clear lane ·
terrain-following flight · flares and shootable missiles · turbo · bomb aim marker · random rain and storms ·
shader water with surf and rain ripples · adaptive music · ElevenLabs radio voices with browser-speech fallback ·
options screen (volumes, shake, vibration, graphics auto/high/low) · controller rumble and phone vibration.

## Voice lines
`node tools/lines.mjs` collects every spoken line into `voice/lines.json`. `npm run voices` generates any missing
clips with ElevenLabs into `voice/clips/<id>.mp3` (git-ignored) and bundles them into `src/voice-clips.ts`.
To use studio recordings, drop files named `<id>.mp3` into `voice/clips/` and run `npm run voices`; existing
files are kept. The API key comes from `ELEVENLABS_API_KEY` or a proxy-injected header. Never commit it.

## Code map
- `src/world.ts` islands, terrain, water, day/night, ship pathfinding (A*)
- `src/sim.ts` bay economy: production, convoys, upgrades, defense building, drydock, air raids, difficulty
- `src/entities.ts` carrier, foundries, defenses, convoys, aircraft, dreadnought, civilians
- `src/player.ts` gunship flight model (fixed altitude), weapons, landing/rearming
- `src/game.ts` loop, combat, scoring, events, camera, intro/victory/defeat cinematics
- `src/audio.ts` synthesized SFX and adaptive music; `src/comms.ts` voice-overs, subtitles, news ticker
- `src/hud.ts` HUD and minimap; `src/ambient.ts` villagers, birds, cranes, lighthouses, trees

## Windows desktop app

`desktop/` wraps the single-file build in Electron. Display modes (Options > Display): Windowed, Fullscreen and Borderless fullscreen; Alt+Enter or F11 toggles fullscreen.

- Run locally: `npm run build:single && cd desktop && npm install && npm start`
- Windows installer and portable exe: `cd desktop && npm run dist:win` (or download them from the "Windows build" GitHub Actions run, under Artifacts)
- Editions: `TB_EDITION=demo` packages the free demo (Operation 1 only, "Get the full game on Steam"). `TB_STEAM_APP_ID` turns on Steam (achievements, overlay) for that app id; `TB_STEAM_FULL_APP_ID` is the store page the demo links to. In CI these come from the repository variables `STEAM_APP_ID` and `STEAM_DEMO_APP_ID`.
- Linux / SteamOS: `npm run dist:linux` in desktop/ makes an AppImage plus `release/linux-unpacked` (Steam depot / itch folder). `.github/workflows/linux.yml` builds both editions on every push. In SteamOS Game Mode the UI is scaled up 1.25x for handheld screens; Linux builds run without Chromium's SUID sandbox (the game only loads its own page).
- itch.io: `TB_STORE=itch TB_STORE_URL=https://you.itch.io/game` packages an itch build (never starts Steam; the demo's button opens that page). A web build becomes the browser demo with `VITE_TB_EDITION=demo VITE_TB_STORE_URL=... npm run build:single`. `.github/workflows/itch.yml` pushes the channels `windows`, `windows-demo`, `linux`, `linux-demo` and `html5-demo` with butler once the secret `BUTLER_API_KEY` and the variables `ITCH_USER` and `ITCH_GAME` exist; until then it skips.
- Steam achievements use the same API names as the game's achievement ids (see `src/achievements.ts`). Without the Steam client the game runs normally.
