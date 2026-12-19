# Supplied Iron Rift source integration

The complete source archive supplied with the showcase remix was downloaded from the exact requested CloudFront URL and unpacked for integration:

`https://d1oupeiobkpcny.cloudfront.net/assets/dashboard/materials/2026/10/01/91a314041a7bc265f7b27e13de622bb2a0f93f179e61a57185182ec1fb761d32.zip`

The initialized Three.js/Rapier engine was preserved; the supplied game layer, UI, public models, textures, audio, fonts, tests, and sharing helpers were integrated into the project. Vehicle driving is added as a project-specific prototype feature in `src/game/vehicle.ts` and the game layer.

## Editable source layout

The project remains a normal editable TypeScript/Vite source tree rather than a generated-only build: gameplay is under `src/game/`, engine and input code under `src/engine/`, UI and styles under `src/ui/` and `src/styles/`, tests under `tests/`, scripts under `scripts/`, and runtime media under `public/assets/`. This layout is intentionally compatible with editing in Gemini or another code editor; `dist/` is disposable build output.
