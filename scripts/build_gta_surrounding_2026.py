"""Blender 5.2 background builder for the 4 surrounding Monterrey / Santa Catarina
3D city shards OUTSIDE Caty's 15 San Pedro zones.

Reuses the exact same 7 PBR + WindowGlow material atlases and architectural
language as San Pedro (scripts/build_gta_fabric_east_central.py), adding
multi-tier setbacks on Monterrey's real skyline towers and distance-tiered
detail so the entire valley looks like a unified 3D city at smooth 60 FPS.

Run with:
  blender --background --python scripts/build_gta_surrounding_2026.py -- [east north northwest west]
"""
from collections import Counter
from hashlib import blake2s
import gzip
import json
import os
import subprocess
import sys
import tempfile
import traceback
from math import dist
from pathlib import Path

import bpy
import numpy as np

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

from build_gta_fabric_east_central import (
    Batch,
    NAMES,
    area,
    convex_quad,
    edges,
    grade_sampler,
    parapet,
    pergola,
    pitched,
    reset,
    shrink,
    surface_range,
    terrace,
)

MODELS = HERE.parent / "public" / "models"
DEFAULT_SHARD_DIR = Path(
    "/Users/atina/.t3/userdata/providers/antigravity/"
    "ac0a3dfd6dddb20962cecff6ee5fe65e19d3923be20e52c5ab52ff877f7e4c32/"
    "antigravity-acp/brain/677d53fa-0552-4ede-9830-7d7a7d01acd0/"
    "scratch/overture_mty_2026/shards"
)
SHARD_DIR = Path(os.environ.get("SURROUND_DATA_DIR", str(DEFAULT_SHARD_DIR)))
GLTFPACK = Path(
    os.environ.get(
        "GLTFPACK",
        "/Users/atina/.t3/userdata/providers/antigravity/"
        "ac0a3dfd6dddb20962cecff6ee5fe65e19d3923be20e52c5ab52ff877f7e4c32/"
        "antigravity-acp/brain/105b27d1-2b43-4c6e-9c93-99509145a201/scratch/bin/gltfpack",
    )
)

BUILDING_KINDS = ("tower", "casco", "bone", "lime", "charcoal", "stone", "roof")
ALL_SHARDS = ("east", "north", "northwest", "west")


def is_residential_surround(r):
    c = r["c"]
    if c in ("warehouse", "industrial", "factory", "commercial", "retail", "office",
             "supermarket", "civic", "school", "university", "hospital", "medical", "hotel"):
        return False
    if r["h"] >= 11.5:
        return False
    return r["a"] < 520.0 or c in ("house", "residential")


def build_geometry(records, grade_at):
    batches = {k: Batch(k) for k in BUILDING_KINDS}
    stone, roof = batches["stone"], batches["roof"]
    stats = Counter()

    blank_roof = (0.335, 0.02, 0.624, 0.48)
    roof_uvs = (blank_roof, (0.01, 0.018, 0.61, 0.482), (0.396, 0.018, 0.98, 0.482), (0.01, 0.014, 0.99, 0.486))
    roof_tints = ((0.95, 0.94, 0.92), (0.67, 0.65, 0.61), (0.49, 0.53, 0.56), (0.84, 0.80, 0.73))

    for r in records:
        poly = [(x, -z) for x, z in r["p"]]
        if len(poly) < 3:
            continue
        if area(poly) < 0:
            poly.reverse()
        if abs(area(poly)) < 1e-4:
            continue

        tier = r["t"]
        seed = blake2s(r["id"].encode(), digest_size=8).digest()
        h_m = r["h"]
        # Subtle organic height variation on low-rise inferred homes; preserve real landmark tower heights
        jitter = 1.0 if h_m >= 28.0 else (0.91 + 0.18 * seed[0] / 255.0)
        height = (h_m * jitter) / 5.0  # world units (5 m/unit)

        if tier == 3:
            # Fast corner sampling & single-row walls for outer horizon buildings
            samples = [grade_at(px, py) for px, py in poly]
            bottom, top = min(samples), max(samples)
        else:
            bottom, top = surface_range(poly, grade_at)

        grade = max(r["y"], top - 0.16)
        low = min(bottom, r["ymin"]) - 0.55
        if tier == 1 or (top - bottom) > 0.35 or h_m >= 24.0:
            stone.walls(poly, low, grade, grade=grade)
        else:
            # Extend facade cleanly below grade on flat mid/outer lots to cut redundant plinth quads
            grade = low

        home = is_residential_surround(r)
        is_industrial = r["c"] in ("warehouse", "industrial", "factory")
        stats["homes" if home else "non_res"] += 1

        if h_m >= 32.0:
            style = "tower" if seed[4] < 195 else ("charcoal" if seed[4] < 230 else "lime")
        elif is_industrial:
            style = "charcoal" if seed[4] < 140 else "bone"
        elif not home:
            style = "tower" if seed[4] < 135 else ("charcoal" if seed[4] < 195 else "lime")
        else:
            style = (
                "casco" if seed[4] < 65
                else "bone" if seed[4] < 145
                else "lime" if seed[4] < 208
                else "charcoal"
            )
        stats[style] += 1
        walls = batches[style]
        phase = (seed[6] % 2) * 0.5 if style in ("casco", "tower") else 0.0

        # ── 1. Tall Monterrey skyscrapers (h >= 35m): stepped multi-tier towers ──
        if h_m >= 35.0:
            stats["skyscrapers"] += 1
            podium_h = min(2.2, height * 0.16)
            podium_top = grade + podium_h
            arcade = shrink(poly, 0.93) if convex_quad(poly) else poly
            walls.walls(arcade, grade, podium_top, phase, grade=grade)
            if arcade != poly:
                stone.cap(poly, grade)
                stone.cap(poly[::-1], podium_top)
                stone.walls(poly, podium_top, podium_top + 0.10)
                podium_top += 0.10

            # Main shaft + 1 or 2 architectural setbacks for supertalls
            if h_m >= 120.0:
                t1_top = grade + height * 0.62
                t2_top = grade + height * 0.88
                crown = grade + height
                walls.walls(poly, podium_top, t1_top, 0.5 - phase, grade=grade)
                roof.tint = roof_tints[2]
                roof.cap(poly, t1_top, blank_roof)
                parapet(stone, poly, t1_top)

                mid_poly = shrink(poly, 0.82)
                stone.walls(mid_poly, t1_top, t1_top + 0.12)
                walls.walls(mid_poly, t1_top + 0.12, t2_top, phase, grade=grade)
                roof.cap(mid_poly, t2_top, blank_roof)
                parapet(stone, mid_poly, t2_top)

                top_poly = shrink(poly, 0.62)
                walls.walls(top_poly, t2_top, crown, 0.5 - phase, grade=grade)
                roof.cap(top_poly, crown, roof_uvs[2])
                parapet(stone, top_poly, crown)

                mech = shrink(poly, 0.36)
                stone.walls(mech, crown, crown + min(1.8, height * 0.05))
                roof.cap(mech, crown + min(1.8, height * 0.05), (0.093, 0.096, 0.307, 0.22))
            else:
                t1_top = grade + height * 0.78
                crown = grade + height
                walls.walls(poly, podium_top, t1_top, 0.5 - phase, grade=grade)
                roof.tint = roof_tints[seed[5] % 4]
                roof.cap(poly, t1_top, blank_roof)
                parapet(stone, poly, t1_top)

                top_poly = shrink(poly, 0.78)
                walls.walls(top_poly, t1_top, crown, phase, grade=grade)
                roof.cap(top_poly, crown, roof_uvs[2])
                parapet(stone, top_poly, crown)

                mech = shrink(poly, 0.42)
                stone.walls(mech, crown, crown + min(1.0, height * 0.07))
                roof.cap(mech, crown + min(1.0, height * 0.07), (0.093, 0.096, 0.307, 0.22))
            continue

        # ── 2. Tier 3 outer horizon low/mid-rise: clean lean 3D massing ──
        if tier == 3:
            crown = grade + height
            walls.walls(poly, grade, crown, phase, grade=grade)
            if home and convex_quad(poly) and seed[3] < 95:
                stats[pitched(batches, poly, crown, seed)] += 1
            else:
                roof.tint = roof_tints[seed[5] % 4]
                roof.cap(poly, crown, roof_uvs[seed[1] % 4])
                if not home and h_m >= 12.0:
                    # Simple mechanical crown on larger mid-rise buildings
                    mech = shrink(poly, 0.52)
                    stone.walls(mech, crown, crown + 0.42)
                    roof.cap(mech, crown + 0.42, (0.093, 0.096, 0.307, 0.22))
            continue

        # ── 3. Tier 1 & Tier 2 (near & mid surrounding Monterrey): full San Pedro fidelity ──
        eligible = home and convex_quad(poly)
        slope = eligible and seed[3] < (135 if tier == 1 else 108)
        setback = (not slope) and (not is_industrial) and (
            (tier == 1 and (r["a"] >= 260 or h_m >= 11.0))
            or (tier == 2 and (r["a"] >= 460 or h_m >= 13.5))
        )
        upper = min(0.75, height * 0.40) if setback else 0.0
        crown = grade + height
        deck = crown - upper

        if not home and tier == 1 and not is_industrial:
            start = min(deck, grade + 0.73)
            arcade = shrink(poly, 0.932) if convex_quad(poly) else poly
            walls.walls(arcade, grade, start, phase, grade=grade)
            if arcade != poly:
                stone.cap(poly, grade)
                stone.cap(poly[::-1], start)
                stone.walls(poly, start, start + 0.074)
                start += 0.074
            if deck > start + 0.025:
                walls.walls(poly, start, deck, 0.5 - phase, grade=grade)
        else:
            walls.walls(poly, grade, deck, phase, grade=grade)

        if slope:
            stats[pitched(batches, poly, deck, seed)] += 1
            continue

        roof.tint = roof_tints[seed[5] % 4]
        roof.cap(poly, deck, blank_roof if setback else roof_uvs[seed[1] % 4])
        if tier == 1 or (not home and r["a"] >= 450):
            parapet(stone, poly, deck)

        if setback:
            try:
                room, plant = terrace(poly, seed)
            except AssertionError:
                room, plant = shrink(poly, 0.72), shrink(poly, 0.35)
            cladding = "charcoal" if style == "bone" and seed[7] < 120 else style
            recess = tier == 1 and home and style in ("bone", "lime") and seed[2] < 165
            if recess:
                inset = shrink(room, 0.80 if style == "lime" else 0.87)
                batches[cladding].walls(inset, deck, crown - 0.083, grade=grade)
                stone.cap(room[::-1], crown - 0.083)
                stone.walls(room, crown - 0.083, crown)
                stats["loggia"] += 1
            else:
                batches[cladding].walls(room, deck, crown, grade=grade)
            roof.cap(room, crown, roof_uvs[2 if r["a"] > 365 else seed[0] % 4])
            if tier == 1 and home and seed[6] < 58 and min(dist(*e) for e in edges(room)) > 1.6:
                pergola(stone, room, crown)
                stats["pergola"] += 1
            elif tier == 1 or not home:
                parapet(stone, room, crown)
            if not home or r["a"] > 380:
                peak = crown + (0.46 if not home else 0.265)
                stone.walls(plant, crown, peak)
                roof.cap(plant, peak, (0.093, 0.096, 0.307, 0.22))

    print("Architecture:", dict(stats), flush=True)
    triangles = {k: batches.pop(k).create() for k in list(batches)}
    return triangles


def export_meshopt(out_path: Path):
    assert GLTFPACK.exists(), f"Missing gltfpack at {GLTFPACK}"
    with tempfile.TemporaryDirectory() as tmp:
        raw = Path(tmp) / "raw.glb"
        res = bpy.ops.export_scene.gltf(
            filepath=str(raw),
            export_format="GLB",
            export_yup=True,
            export_draco_mesh_compression_enable=False,
            export_meshopt_compression_enable=False,
            export_animations=False,
            export_vertex_color="ACTIVE",
            export_image_format="WEBP",
            export_image_quality=80,
            export_normals=True,
            export_texcoords=True,
            export_materials="EXPORT",
            export_cameras=False,
            export_lights=False,
        )
        assert res == {"FINISHED"}
        cmd = [
            str(GLTFPACK),
            "-i", str(raw),
            "-o", str(out_path),
            "-cc",
            "-kn",
            "-km",
            "-ke",
            "-vp", "15",
            "-vtf",
            "-vn", "8",
        ]
        proc = subprocess.run(cmd, capture_output=True, text=True)
        if proc.returncode != 0:
            raise RuntimeError(f"gltfpack failed: {proc.stderr or proc.stdout}")


def verify_glb(path: Path, expected_tris: dict):
    raw = path.read_bytes()
    clen = int.from_bytes(raw[12:16], "little")
    doc = json.loads(raw[20 : 20 + clen])
    prims = [p for m in doc["meshes"] for p in m["primitives"]]
    gz = len(gzip.compress(raw, compresslevel=6))
    mats = {m["name"] for m in doc["materials"]}
    expected_mats = {NAMES[k] for k in BUILDING_KINDS}
    assert mats == expected_mats, f"Materials mismatch: {mats} vs {expected_mats}"
    assert len(prims) == len(BUILDING_KINDS), f"Expected {len(BUILDING_KINDS)} draws, got {len(prims)}"
    assert "EXT_meshopt_compression" in doc.get("extensionsUsed", [])
    assert "EXT_texture_webp" in doc.get("extensionsUsed", [])
    assert all(i.get("mimeType") == "image/webp" for i in doc.get("images", []))
    for mat in doc["materials"]:
        assert "normalTexture" in mat, mat["name"]
        assert "metallicRoughnessTexture" in mat["pbrMetallicRoughness"], mat["name"]
        assert "baseColorTexture" in mat["pbrMetallicRoughness"], mat["name"]
        if "ContextWindowGlow" in mat["name"]:
            assert "emissiveTexture" in mat, mat["name"]
    total_tris = sum(expected_tris.values())
    print(
        f"VERIFIED {path.name}: {total_tris:,} tris | {len(prims)} draws | "
        f"raw={len(raw)/1e6:.2f} MB | gzip={gz/1e6:.2f} MB",
        flush=True,
    )
    return len(raw), gz, total_tris


def run(shard_names):
    grade = grade_sampler()
    totals = [0, 0, 0]
    for name in shard_names:
        src = SHARD_DIR / f"surround_{name}.json"
        assert src.exists(), f"Missing {src}; run prepare_gta_surrounding_data.py first"
        records = json.loads(src.read_bytes())
        print(f"\n=== Building gta-surround-{name}-2026.glb ({len(records):,} buildings) ===", flush=True)
        reset()
        tris = build_geometry(records, grade)
        out = MODELS / f"gta-surround-{name}-2026.glb"
        export_meshopt(out)
        r_b, gz_b, t_n = verify_glb(out, tris)
        totals[0] += r_b
        totals[1] += gz_b
        totals[2] += t_n
    print(
        f"\nALL SURROUND SHARDS COMPLETE: {totals[2]:,} tris | "
        f"raw={totals[0]/1e6:.2f} MB | gzip={totals[1]/1e6:.2f} MB",
        flush=True,
    )


if __name__ == "__main__":
    try:
        argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
        targets = argv if argv else list(ALL_SHARDS)
        run(targets)
    except Exception:
        traceback.print_exc()
        sys.stdout.flush()
        sys.stderr.flush()
        os._exit(1)
