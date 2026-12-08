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

Standalone desktop: wrap `dist/` with Electron or Tauri (not set up yet).

## Code map
- `src/world.ts` islands, terrain, water, day/night, ship pathfinding (A*)
- `src/sim.ts` bay economy: production, convoys, upgrades, defense building, drydock, air raids, difficulty
- `src/entities.ts` carrier, foundries, defenses, convoys, aircraft, dreadnought, civilians
- `src/player.ts` gunship flight model (fixed altitude), weapons, landing/rearming
- `src/game.ts` loop, combat, scoring, events, camera, intro/victory/defeat cinematics
- `src/audio.ts` synthesized SFX and adaptive music; `src/comms.ts` voice-overs, subtitles, news ticker
- `src/hud.ts` HUD and minimap; `src/ambient.ts` villagers, birds, cranes, lighthouses, trees
