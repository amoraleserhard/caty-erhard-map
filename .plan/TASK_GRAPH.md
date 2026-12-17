# Task Graph — Caty Erhard Map & Video System

- **T0 (Coordinator — Neon)**: Build & visually verify `data/san-pedro-map-data.json` (15 zone polygons + 38 street polylines + landmarks in both 1440×810 slide-px and WGS84 `[lon, lat]` + Three.js ENU world coords).
- **T1 (Worker 1 — Astra High)**: Phase A Remotion data-driven video pipeline in `video/**`, rendering Episode 1 MP4s (16:9 & 9:16) to `deliverables/para-caty/videos/`.
- **T2 (Worker 2 — Astra High)**: Phase B city-scale 3D San Pedro extension in `src/**` + `index.html`, adding citywide camera preset, all 15 interactive zones, 38 avenues overlay, and detailed landmarks on top of live Google 3D Tiles while preserving all existing hero towers & listing drawers.
- **T3 (Worker 3 — Astra High)**: Client deliverables pack in `deliverables/para-caty/*.md` (B-roll shot list, map/text sequence, questions & `[VERIFICAR]` list, Phase C content multiplication proposal, asset source log).
- **T4 (Coordinator — Neon)**: Deterministic verification (`pnpm typecheck`, `pnpm build`, Remotion render + ffmpeg frame inspection, Playwright real-browser screenshots with Google 3D Tiles streaming).
- **T5 (Opus 5.5 Medium Review)**: Independent cross-family review of diff + outputs against `.plan/CONSTRAINTS.md`, fix any issues.
- **T6 (Coordinator — Neon)**: Prepend summary to `/Users/atina/Hermes System/Worklog.md` and send Telegram notification via `hermes send`.
