# GTA San Pedro 2026 — 100% In-House 3D City Swarm Plan

Goal: Make the **100% in-house 3D San Pedro Garza García** (`Ciudad 3D 2026`, zero Google 3D Tiles slop, instant load, 60 FPS) the default experience — covering **all 15 of Caty's zones wall-to-wall with 33,000+ real 2026 buildings**, crisp 3D paved roads, parks, Club Campestre golf course, 20,000+ GPU-instanced 3D trees, full-frame Sierra Madre mountains, photo-verified hero landmarks across every district, and an opt-in private 3D house showcase registry for Caty's seller leads.

## Disjoint 5-Worker Parallel Astra 6.3 Swarm (`codex_codex_3`, `gpt-6.3-astra`, `reasoningEffort=high`)

1. **`gta-terrain-roads-landscape-2026`**
   - Owns: `scripts/build_gta_terrain_2026.py`, `public/models/gta-terrain-sierra-2026.glb`, `public/models/gta-roads-parks-2026.glb`, `public/models/gta-trees-2026.json`
   - Deliverable: Full-frame sculpted terrain + Sierra Madre (`x=[-2500,1400], z=[-1300,2200]`) using `scripts/sierra_dem_grid_full.json` + crisp 2026 Google Satellite ortho ground inside San Pedro; crisp 3D paved road network (arterials + residential streets), parks, Club Campestre golf greens/fairways, waterways (`roads_and_landscape_sp.json`); and 20,000+ instanced tree transforms (`gta-trees-2026.json`) avoiding buildings/roads.

2. **`gta-city-fabric-east-central-2026`**
   - Owns: `scripts/build_gta_fabric_east_central.py`, `public/models/gta-fabric-east-2026.glb`, `public/models/gta-fabric-central-2026.glb`
   - Deliverable: ~16,500+ real Overture 2026 buildings across Zones 1–7 (`fabric_east_z1_z2_z3.json`, `fabric_central_z4_z5_z6_z7.json`) with rich procedural PBR architectural facade atlas (day/evening window glow, stone/stucco/glass mullions, parapets, stepped hillside foundations, roof details), batched into <=8 materials, Draco-compressed <=7 MB each, zero overlap with existing hero/district models.

3. **`gta-city-fabric-west-2026`**
   - Owns: `scripts/build_gta_fabric_west.py`, `public/models/gta-fabric-midwest-2026.glb`, `public/models/gta-fabric-farwest-2026.glb`
   - Deliverable: ~16,500+ real Overture 2026 buildings across Zones 8–15 (`fabric_west_mid_z8_z9_z10_z11.json`, `fabric_far_west_z12_z13_z14_z15.json`) with zone-authentic Regio hillside residences (Zones 8–11), historic Casco Urbano heritage fabric (Zone 12), and contemporary Valle Poniente/UDEM/Santa Catarina urban blocks (Zones 13–15), batched <=8 materials, Draco <=7 MB each.

4. **`gta-hero-landmarks-wave2-2026`**
   - Owns: `scripts/build_hero_landmarks_wave2_2026.py`, `public/models/hero-landmarks-wave2-2026.glb`, `public/models/hero-landmarks-wave2-masks.json`
   - Deliverable: Real-photo-verified Wave 2 hero landmarks filling the under-covered zones: Hotel Chipinque (Zone 4), ASFM / Colegio San Roberto (Zone 4), Parroquia de Nuestra Señora de Fátima + Plaza Fátima (Zone 6/7), Calzada del Valle & Calzada San Pedro iconic monuments/arches (Zone 7), Museo El Centenario (Zone 12), Hospital Ángeles Valle Oriente (Zone 1), Costco & Walmart Valle Oriente (Zone 1/2), Consulado General de EE.UU. Monterrey (Zone 13/15), UDEM Rectoría + Biblioteca + Teatro UDEM (Zone 15), Prepa Tec Santa Catarina (Zone 15). Zero overlap with existing Districts 1–4.

5. **`gta-engine-and-optin-homes-2026`**
   - Owns: `src/components/scene/SanPedroSkyline.tsx`, `src/components/scene/InstancedTrees3D.tsx`, `src/data/featuredHomes3D.ts`, `src/components/hud/ControlDock.tsx`, `src/components/quiz/ZoneMatchModal.tsx`, `src/App.tsx`
   - Deliverable: Makes 100% in-house `Ciudad 3D 2026` the default (`useGoogleTiles = false`, keeping `Satélite 3D` optional toggle); mounts full terrain, roads/parks, 20k-tree GPU `InstancedMesh`, all 4 fabric GLBs (33k buildings), all 4 existing districts + Hero Towers + Wave 2 landmarks with graceful error boundaries; extends camera/fog for full `x=[-2006, 828]` exploration; adds opt-in private 3D house showcase registry (`featuredHomes3D.ts`) + Caty privacy-authorized seller 3D house CTA.

## Integration Exclusions Reported by Worker 4 (Wave 2 Heroes)
- Exclude from East fabric (`gta-fabric-east-2026.glb`): `65d08079-c7b`, `b3ce53a1-5b2`, `ba56b53f-a0c`, `a844c0da-976`
- Exclude from Far West fabric (`gta-fabric-farwest-2026.glb`): `c5ec2f99-6d5`, `1bea0d13-6bd`, `816b0263-fc6`

