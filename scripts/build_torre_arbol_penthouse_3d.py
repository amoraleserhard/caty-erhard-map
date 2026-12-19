#!/usr/bin/env python3
"""Build the stylized architectural 3D interior tour model for Torre Árbol Penthouse (EB-XL0394).

Standalone Python + NumPy glTF 2.0 binary (.glb) generator (also runnable with
Blender's bundled Python 3.13: `/Applications/Blender.app/Contents/Resources/5.2/python/bin/python3.13`).

Outputs:
    public/models/torre-arbol-penthouse-3d.glb

Coordinate convention:
    glTF 2.0 right-handed Y-up meters (X = East, Y = Up, Z = South),
    matching Three.js 1:1.

Note:
    This is an illustrative architectural 3D guide modeled schematically from
    the listing summary (687.18 m² total: 535.2 m² interior + 151.98 m² terraces,
    3 en-suite bedrooms, 3.5 baths, direct elevator entry) and verified listing
    photographs. It is not a surveyed architectural plan.
"""
from __future__ import annotations

import json
import math
import struct
import zlib
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parent.parent
OUT_GLB = ROOT / "public" / "models" / "torre-arbol-penthouse-3d.glb"
OUT_GLB.parent.mkdir(parents=True, exist_ok=True)


# ---------------------------------------------------------------------------
# Color & pure-Python PNG encoding helpers
# ---------------------------------------------------------------------------

def hex_to_linear_rgb(code: str) -> list[float]:
    code = code.lstrip("#")
    out: list[float] = []
    for i in (0, 2, 4):
        c = int(code[i : i + 2], 16) / 255.0
        out.append(c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4)
    return out


def encode_png_rgb(rgb_u8: np.ndarray) -> bytes:
    """Encode an (H, W, 3) uint8 array into a compact valid PNG byte string."""
    h, w, c = rgb_u8.shape
    assert c == 3 and rgb_u8.dtype == np.uint8

    # Prepend filter byte 0 (None) to each scanline
    raw = np.empty((h, w * 3 + 1), dtype=np.uint8)
    raw[:, 0] = 0
    raw[:, 1:] = rgb_u8.reshape(h, w * 3)
    compressed = zlib.compress(raw.tobytes(), level=9)

    def chunk(tag: bytes, data: bytes) -> bytes:
        crc = zlib.crc32(tag + data) & 0xFFFFFFFF
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", crc)

    ihdr = struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0)
    return (
        b"\x89PNG\r\n\x1a\n"
        + chunk(b"IHDR", ihdr)
        + chunk(b"IDAT", compressed)
        + chunk(b"IEND", b"")
    )


# ---------------------------------------------------------------------------
# Procedural seamless architectural textures matched to real listing photos
# ---------------------------------------------------------------------------

def make_emperador_marble_png(size: int = 512) -> bytes:
    """Dark Emperador brown/charcoal veined marble matching photos 01-03 & 06."""
    rng = np.random.default_rng(42)
    y, x = np.mgrid[0:size, 0:size] / float(size)

    warp_x = (
        0.18 * np.sin(2 * math.pi * (x * 2 + y * 1) + 0.4)
        + 0.09 * np.sin(2 * math.pi * (x * 4 - y * 3) + 1.7)
        + 0.04 * np.sin(2 * math.pi * (x * 7 + y * 5) + 2.3)
    )
    warp_y = (
        0.18 * np.cos(2 * math.pi * (x * 1 - y * 2) + 1.1)
        + 0.09 * np.cos(2 * math.pi * (x * 3 + y * 4) + 0.2)
        + 0.04 * np.cos(2 * math.pi * (x * 6 - y * 6) + 3.1)
    )
    u = x + warp_x
    v = y + warp_y

    cloud = (
        0.50
        + 0.25 * np.sin(2 * math.pi * (u * 2 + v * 2))
        + 0.15 * np.cos(2 * math.pi * (u * 3 - v * 2) + 1.2)
        + 0.10 * np.sin(2 * math.pi * (u * 5 + v * 4) + 2.6)
    )
    cloud = np.clip(cloud, 0.0, 1.0)

    v1 = np.abs(np.sin(2 * math.pi * (u * 2.0 + v * 1.0 + 0.15 * np.sin(2 * math.pi * u * 3))))
    vein1 = np.power(np.clip(1.0 - v1 * 12.0, 0.0, 1.0), 2.2)

    v2 = np.abs(np.sin(2 * math.pi * (u * 1.0 - v * 3.0 + 0.2 * np.cos(2 * math.pi * v * 4)) + 1.3))
    vein2 = np.power(np.clip(1.0 - v2 * 16.0, 0.0, 1.0), 2.6) * 0.65

    veins = np.clip(vein1 + vein2, 0.0, 1.0)

    grout = np.zeros((size, size), dtype=np.float32)
    for idx in (0, 1, size // 2, size // 2 + 1):
        grout[idx % size, :] = 0.28
        grout[:, idx % size] = 0.28

    dark_col = np.array([0.17, 0.14, 0.12], dtype=np.float32)
    mid_col = np.array([0.29, 0.24, 0.20], dtype=np.float32)
    vein_col = np.array([0.78, 0.69, 0.57], dtype=np.float32)

    rgb = dark_col + (mid_col - dark_col) * cloud[..., None]
    rgb = rgb * (1.0 - veins[..., None] * 0.72) + vein_col * (veins[..., None] * 0.72)
    rgb += rng.normal(0.0, 0.007, (size, size, 1)).astype(np.float32)
    rgb = np.clip(rgb - grout[..., None] * 0.15, 0.02, 0.96)
    return encode_png_rgb((rgb * 255.0).astype(np.uint8))


def make_walnut_planks_png(size: int = 512) -> bytes:
    """Dark smoked-walnut hardwood planks matching bedroom photos 07 & 08."""
    rng = np.random.default_rng(77)
    y, x = np.mgrid[0:size, 0:size] / float(size)

    planks_y = 10
    plank_row = np.floor(y * planks_y).astype(np.int32)
    local_y = (y * planks_y) - plank_row

    offset = (plank_row * 0.37) % 1.0
    stagger_x = (x * 2.0 + offset) % 1.0
    plank_id = plank_row * 17 + np.floor(x * 2.0 + offset).astype(np.int32)

    plank_tone = ((plank_id * 1103515245 + 12345) & 0xFFFF) / 65535.0
    plank_tone = 0.85 + 0.30 * plank_tone

    grain = (
        0.50
        + 0.25 * np.sin(2 * math.pi * (y * 64 + 0.4 * np.sin(2 * math.pi * x * 2)))
        + 0.15 * np.sin(2 * math.pi * (y * 130 + 0.8 * np.cos(2 * math.pi * x * 3)))
        + 0.10 * np.cos(2 * math.pi * (x * 6 + y * 28))
    )
    grain = np.clip(grain, 0.0, 1.0)

    seam_h = (local_y < 0.032) | (local_y > 0.968)
    seam_v = (stagger_x < 0.007) | (stagger_x > 0.993)
    seam = (seam_h | seam_v).astype(np.float32)

    base_dark = np.array([0.19, 0.14, 0.105], dtype=np.float32)
    base_warm = np.array([0.31, 0.23, 0.17], dtype=np.float32)

    rgb = (base_dark + (base_warm - base_dark) * grain[..., None]) * plank_tone[..., None]
    rgb += rng.normal(0.0, 0.006, (size, size, 1)).astype(np.float32)
    rgb = np.clip(rgb - seam[..., None] * 0.11, 0.03, 0.86)
    return encode_png_rgb((rgb * 255.0).astype(np.uint8))


def make_terrace_paver_png(size: int = 256) -> bytes:
    """Large-format matte warm-gray porcelain terrace pavers matching photo 02."""
    rng = np.random.default_rng(108)
    y, x = np.mgrid[0:size, 0:size] / float(size)

    tiles = 4
    gx = (x * tiles) % 1.0
    gy = (y * tiles) % 1.0
    grout = ((gx < 0.022) | (gy < 0.022)).astype(np.float32)

    stone = (
        0.50
        + 0.22 * np.sin(2 * math.pi * (x * 3 + y * 2))
        + 0.15 * np.cos(2 * math.pi * (x * 5 - y * 4))
    )
    base = np.array([0.55, 0.54, 0.52], dtype=np.float32)
    rgb = base * (0.94 + 0.12 * stone[..., None])
    rgb -= grout[..., None] * 0.13
    rgb += rng.normal(0.0, 0.008, (size, size, 1)).astype(np.float32)
    rgb = np.clip(rgb, 0.12, 0.88)
    return encode_png_rgb((rgb * 255.0).astype(np.uint8))


def make_concrete_png(size: int = 256) -> bytes:
    """Subtle raw architectural cast concrete for the corner round column (photos 01 & 03)."""
    rng = np.random.default_rng(512)
    y, x = np.mgrid[0:size, 0:size] / float(size)
    mottle = (
        0.50
        + 0.22 * np.sin(2 * math.pi * (x * 2 + y * 3) + 0.5)
        + 0.14 * np.cos(2 * math.pi * (x * 5 - y * 4) + 1.8)
        + 0.08 * np.sin(2 * math.pi * (x * 9 + y * 7))
    )
    mottle = np.clip(mottle, 0.0, 1.0)
    base = np.array([0.59, 0.58, 0.55], dtype=np.float32)
    rgb = base * (0.86 + 0.24 * mottle[..., None])
    rgb += rng.normal(0.0, 0.015, (size, size, 1)).astype(np.float32)
    rgb = np.clip(rgb, 0.2, 0.85)
    return encode_png_rgb((rgb * 255.0).astype(np.uint8))


# ---------------------------------------------------------------------------
# Compact glTF 2.0 Scene Builder
# ---------------------------------------------------------------------------

class PrimitiveAccumulator:
    def __init__(self) -> None:
        self.positions: list[tuple[float, float, float]] = []
        self.normals: list[tuple[float, float, float]] = []
        self.uvs: list[tuple[float, float]] = []
        self.indices: list[int] = []

    def add_triangle(
        self,
        p0: tuple[float, float, float],
        p1: tuple[float, float, float],
        p2: tuple[float, float, float],
        n0: tuple[float, float, float],
        n1: tuple[float, float, float],
        n2: tuple[float, float, float],
        uv0: tuple[float, float] = (0.0, 0.0),
        uv1: tuple[float, float] = (1.0, 0.0),
        uv2: tuple[float, float] = (1.0, 1.0),
    ) -> None:
        base = len(self.positions)
        self.positions.extend((p0, p1, p2))
        self.normals.extend((n0, n1, n2))
        self.uvs.extend((uv0, uv1, uv2))
        self.indices.extend((base, base + 1, base + 2))

    def add_quad_flat(
        self,
        p0: tuple[float, float, float],
        p1: tuple[float, float, float],
        p2: tuple[float, float, float],
        p3: tuple[float, float, float],
        uv0: tuple[float, float],
        uv1: tuple[float, float],
        uv2: tuple[float, float],
        uv3: tuple[float, float],
    ) -> None:
        # Compute outward normal from (p1 - p0) x (p2 - p0)
        ux, uy, uz = p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]
        vx, vy, vz = p2[0] - p0[0], p2[1] - p0[1], p2[2] - p0[2]
        nx = uy * vz - uz * vy
        ny = uz * vx - ux * vz
        nz = ux * vy - uy * vx
        length = math.sqrt(nx * nx + ny * ny + nz * nz) or 1.0
        n = (nx / length, ny / length, nz / length)

        base = len(self.positions)
        self.positions.extend((p0, p1, p2, p3))
        self.normals.extend((n, n, n, n))
        self.uvs.extend((uv0, uv1, uv2, uv3))
        self.indices.extend((base, base + 1, base + 2, base, base + 2, base + 3))


class GLTFBuilder:
    def __init__(self) -> None:
        self.materials: list[dict] = []
        self.mat_index_by_name: dict[str, int] = {}
        self.images: list[tuple[str, bytes]] = []
        self.meshes: dict[str, dict[int, PrimitiveAccumulator]] = {}

    def add_image(self, name: str, png_bytes: bytes) -> int:
        idx = len(self.images)
        self.images.append((name, png_bytes))
        return idx

    def add_material(
        self,
        name: str,
        hex_color: str,
        roughness: float = 0.65,
        metallic: float = 0.0,
        alpha: float = 1.0,
        emission_hex: str | None = None,
        emission_strength: float = 0.0,
        double_sided: bool = False,
        texture_idx: int | None = None,
    ) -> int:
        rgb = hex_to_linear_rgb(hex_color)
        pbr: dict = {
            "baseColorFactor": [1.0, 1.0, 1.0, alpha] if texture_idx is not None else [rgb[0], rgb[1], rgb[2], alpha],
            "roughnessFactor": roughness,
            "metallicFactor": metallic,
        }
        if texture_idx is not None:
            pbr["baseColorTexture"] = {"index": texture_idx}

        mat: dict = {
            "name": name,
            "pbrMetallicRoughness": pbr,
            "doubleSided": double_sided,
        }
        if alpha < 1.0:
            mat["alphaMode"] = "BLEND"
        if emission_hex and emission_strength > 0:
            em = hex_to_linear_rgb(emission_hex)
            scale = min(emission_strength, 1.0)
            mat["emissiveFactor"] = [em[0] * scale, em[1] * scale, em[2] * scale]
            if emission_strength > 1.0:
                mat["extensions"] = {
                    "KHR_materials_emissive_strength": {"emissiveStrength": emission_strength}
                }

        idx = len(self.materials)
        self.materials.append(mat)
        self.mat_index_by_name[name] = idx
        return idx

    def _prim(self, group: str, mat_name: str) -> PrimitiveAccumulator:
        m_idx = self.mat_index_by_name[mat_name]
        bucket = self.meshes.setdefault(group, {})
        if m_idx not in bucket:
            bucket[m_idx] = PrimitiveAccumulator()
        return bucket[m_idx]

    def add_box(
        self,
        group: str,
        x0: float,
        x1: float,
        y0: float,
        y1: float,
        z0: float,
        z1: float,
        mat: str,
        top_mat: str | None = None,
        uv_scale: float = 0.28,
    ) -> None:
        if x1 <= x0 or y1 <= y0 or z1 <= z0:
            return
        # 6 outward-facing CCW quads in glTF right-handed Y-up
        # +Y top
        p_top = self._prim(group, top_mat or mat)
        p_top.add_quad_flat(
            (x0, y1, z1), (x1, y1, z1), (x1, y1, z0), (x0, y1, z0),
            (x0 * uv_scale, z1 * uv_scale), (x1 * uv_scale, z1 * uv_scale),
            (x1 * uv_scale, z0 * uv_scale), (x0 * uv_scale, z0 * uv_scale),
        )
        p = self._prim(group, mat)
        # -Y bottom
        p.add_quad_flat(
            (x0, y0, z0), (x1, y0, z0), (x1, y0, z1), (x0, y0, z1),
            (x0 * uv_scale, z0 * uv_scale), (x1 * uv_scale, z0 * uv_scale),
            (x1 * uv_scale, z1 * uv_scale), (x0 * uv_scale, z1 * uv_scale),
        )
        # +Z south
        p.add_quad_flat(
            (x0, y0, z1), (x1, y0, z1), (x1, y1, z1), (x0, y1, z1),
            (x0 * uv_scale, y0 * uv_scale), (x1 * uv_scale, y0 * uv_scale),
            (x1 * uv_scale, y1 * uv_scale), (x0 * uv_scale, y1 * uv_scale),
        )
        # -Z north
        p.add_quad_flat(
            (x1, y0, z0), (x0, y0, z0), (x0, y1, z0), (x1, y1, z0),
            (x1 * uv_scale, y0 * uv_scale), (x0 * uv_scale, y0 * uv_scale),
            (x0 * uv_scale, y1 * uv_scale), (x1 * uv_scale, y1 * uv_scale),
        )
        # +X east
        p.add_quad_flat(
            (x1, y0, z1), (x1, y0, z0), (x1, y1, z0), (x1, y1, z1),
            (z1 * uv_scale, y0 * uv_scale), (z0 * uv_scale, y0 * uv_scale),
            (z0 * uv_scale, y1 * uv_scale), (z1 * uv_scale, y1 * uv_scale),
        )
        # -X west
        p.add_quad_flat(
            (x0, y0, z0), (x0, y0, z1), (x0, y1, z1), (x0, y1, z0),
            (z0 * uv_scale, y0 * uv_scale), (z1 * uv_scale, y0 * uv_scale),
            (z1 * uv_scale, y1 * uv_scale), (z0 * uv_scale, y1 * uv_scale),
        )

    def add_cylinder(
        self,
        group: str,
        cx: float,
        cz: float,
        y0: float,
        y1: float,
        radius: float,
        mat: str,
        segments: int = 28,
    ) -> None:
        if y1 <= y0:
            return
        p = self._prim(group, mat)
        # Smooth side wall
        for i in range(segments):
            a0 = 2.0 * math.pi * i / segments
            a1 = 2.0 * math.pi * (i + 1) / segments
            c0, s0 = math.cos(a0), math.sin(a0)
            c1, s1 = math.cos(a1), math.sin(a1)
            # Note: in Y-up, (cos a, 0, sin a) advances clockwise from +Y; use (cos a, 0, -sin a) for CCW outward
            p00 = (cx + c0 * radius, y0, cz - s0 * radius)
            p10 = (cx + c1 * radius, y0, cz - s1 * radius)
            p11 = (cx + c1 * radius, y1, cz - s1 * radius)
            p01 = (cx + c0 * radius, y1, cz - s0 * radius)
            n0 = (c0, 0.0, -s0)
            n1 = (c1, 0.0, -s1)
            u0 = i / segments
            u1 = (i + 1) / segments
            p.add_triangle(p00, p10, p11, n0, n1, n1, (u0, 0.0), (u1, 0.0), (u1, 1.0))
            p.add_triangle(p00, p11, p01, n0, n1, n0, (u0, 0.0), (u1, 1.0), (u0, 1.0))
            # Top cap
            p.add_triangle(
                (cx, y1, cz), p01, p11,
                (0.0, 1.0, 0.0), (0.0, 1.0, 0.0), (0.0, 1.0, 0.0),
                (0.5, 0.5), (0.5 + 0.5 * c0, 0.5 - 0.5 * s0), (0.5 + 0.5 * c1, 0.5 - 0.5 * s1),
            )
            # Bottom cap
            p.add_triangle(
                (cx, y0, cz), p10, p00,
                (0.0, -1.0, 0.0), (0.0, -1.0, 0.0), (0.0, -1.0, 0.0),
                (0.5, 0.5), (0.5 + 0.5 * c1, 0.5 - 0.5 * s1), (0.5 + 0.5 * c0, 0.5 - 0.5 * s0),
            )

    def add_ellipsoid(
        self,
        group: str,
        cx: float,
        cy: float,
        cz: float,
        rx: float,
        ry: float,
        rz: float,
        mat: str,
        u_segs: int = 12,
        v_segs: int = 8,
    ) -> None:
        p = self._prim(group, mat)

        def pt_and_n(iu: int, iv: int):
            theta = 2.0 * math.pi * iu / u_segs
            phi = math.pi * iv / v_segs  # 0 (top) to pi (bottom)
            sp, cp = math.sin(phi), math.cos(phi)
            ct, st = math.cos(theta), math.sin(theta)
            nx, ny, nz = sp * ct, cp, -sp * st
            pos = (cx + nx * rx, cy + ny * ry, cz + nz * rz)
            # Scale-adjusted normal
            nnx, nny, nnz = nx / rx, ny / ry, nz / rz
            l = math.sqrt(nnx * nnx + nny * nny + nnz * nnz) or 1.0
            return pos, (nnx / l, nny / l, nnz / l), (iu / u_segs, iv / v_segs)

        for iv in range(v_segs):
            for iu in range(u_segs):
                p00, n00, uv00 = pt_and_n(iu, iv)
                p10, n10, uv10 = pt_and_n(iu + 1, iv)
                p01, n01, uv01 = pt_and_n(iu, iv + 1)
                p11, n11, uv11 = pt_and_n(iu + 1, iv + 1)
                if iv > 0:
                    p.add_triangle(p00, p01, p10, n00, n01, n10, uv00, uv01, uv10)
                if iv < v_segs - 1:
                    p.add_triangle(p10, p01, p11, n10, n01, n11, uv10, uv01, uv11)

    def add_freestanding_tub(
        self,
        group: str,
        cx: float,
        cz: float,
        length_z: float = 1.78,
        width_x: float = 0.84,
        height: float = 0.58,
    ) -> None:
        """Sculptural oval freestanding soaking tub matching photo 09."""
        segs = 32
        p = self._prim(group, "Porcelain_Tub")

        def ring(y: float, sx: float, sz: float):
            pts = []
            for i in range(segs):
                a = 2.0 * math.pi * i / segs
                px = cx + math.cos(a) * (width_x * 0.5 * sx)
                pz = cz - math.sin(a) * (length_z * 0.5 * sz)
                pts.append((px, y, pz))
            return pts

        r_out0 = ring(0.0, 0.80, 0.84)
        r_out1 = ring(height * 0.38, 0.96, 0.97)
        r_out2 = ring(height, 1.00, 1.00)
        r_in_top = ring(height, 0.86, 0.90)
        r_in_bot = ring(0.14, 0.72, 0.78)

        def strip(ra, rb, inward: bool = False):
            for i in range(segs):
                j = (i + 1) % segs
                if inward:
                    p.add_quad_flat(ra[j], ra[i], rb[i], rb[j], (0, 0), (1, 0), (1, 1), (0, 1))
                else:
                    p.add_quad_flat(ra[i], ra[j], rb[j], rb[i], (0, 0), (1, 0), (1, 1), (0, 1))

        strip(r_out0, r_out1, inward=False)
        strip(r_out1, r_out2, inward=False)
        strip(r_out2, r_in_top, inward=False)
        strip(r_in_top, r_in_bot, inward=False)

        # Inner floor fan (facing +Y)
        center_in = (cx, 0.14, cz)
        for i in range(segs):
            j = (i + 1) % segs
            p.add_triangle(
                center_in, r_in_bot[i], r_in_bot[j],
                (0.0, 1.0, 0.0), (0.0, 1.0, 0.0), (0.0, 1.0, 0.0),
            )

        # Brushed-chrome tub filler & hand shower silhouette (photo 09)
        self.add_cylinder(group, cx - width_x * 0.44, cz - length_z * 0.46, 0.0, 0.86, 0.024, "Metal_Steel", segments=14)
        self.add_box(group, cx - width_x * 0.44, cx - width_x * 0.20, 0.79, 0.83, cz - length_z * 0.48, cz - length_z * 0.44, "Metal_Steel")

    def add_window_wall_z(
        self,
        group_frame: str,
        group_glass: str,
        x0: float,
        x1: float,
        z: float,
        y0: float,
        y1: float,
        mullions: int,
        frame_mat: str = "Metal_Aluminum",
        glass_mat: str = "Glass_Curtain",
        thickness: float = 0.08,
    ) -> None:
        self.add_box(group_frame, x0, x1, y0, y0 + 0.07, z - thickness * 0.5, z + thickness * 0.5, frame_mat)
        self.add_box(group_frame, x0, x1, y1 - 0.08, y1, z - thickness * 0.5, z + thickness * 0.5, frame_mat)
        for i in range(mullions + 1):
            mx = x0 + (x1 - x0) * (i / mullions)
            self.add_box(group_frame, mx - 0.032, mx + 0.032, y0, y1, z - thickness * 0.5, z + thickness * 0.5, frame_mat)
        self.add_box(group_glass, x0 + 0.02, x1 - 0.02, y0 + 0.07, y1 - 0.08, z - 0.012, z + 0.012, glass_mat)

    def add_window_wall_x(
        self,
        group_frame: str,
        group_glass: str,
        x: float,
        z0: float,
        z1: float,
        y0: float,
        y1: float,
        mullions: int,
        frame_mat: str = "Metal_Aluminum",
        glass_mat: str = "Glass_Curtain",
        thickness: float = 0.08,
    ) -> None:
        self.add_box(group_frame, x - thickness * 0.5, x + thickness * 0.5, y0, y0 + 0.07, z0, z1, frame_mat)
        self.add_box(group_frame, x - thickness * 0.5, x + thickness * 0.5, y1 - 0.08, y1, z0, z1, frame_mat)
        for i in range(mullions + 1):
            mz = z0 + (z1 - z0) * (i / mullions)
            self.add_box(group_frame, x - thickness * 0.5, x + thickness * 0.5, y0, y1, mz - 0.032, mz + 0.032, frame_mat)
        self.add_box(group_glass, x - 0.012, x + 0.012, y0 + 0.07, y1 - 0.08, z0 + 0.02, z1 - 0.02, glass_mat)

    def add_mountain_ridge(
        self,
        group: str,
        pts_xz_h: list[tuple[float, float, float]],
        base_y: float,
        thickness: float,
        mat: str,
    ) -> None:
        p = self._prim(group, mat)
        n = len(pts_xz_h)
        if n < 2:
            return
        front_bot, front_top, back_bot = [], [], []
        for x, z, peak_y in pts_xz_h:
            dist = math.hypot(x, z) or 1.0
            nx, nz = x / dist, z / dist
            front_bot.append((x - nx * thickness * 0.55, base_y, z - nz * thickness * 0.55))
            front_top.append((x, peak_y, z))
            back_bot.append((x + nx * thickness * 0.85, base_y, z + nz * thickness * 0.85))
        for i in range(n - 1):
            p.add_quad_flat(front_bot[i + 1], front_bot[i], front_top[i], front_top[i + 1], (0, 0), (1, 0), (1, 1), (0, 1))
            p.add_quad_flat(front_top[i + 1], front_top[i], back_bot[i], back_bot[i + 1], (0, 0), (1, 0), (1, 1), (0, 1))

    def export_glb(self, out_path: Path) -> tuple[int, int, int]:
        bin_chunks: list[bytes] = []
        bin_len = 0
        buffer_views: list[dict] = []
        accessors: list[dict] = []
        gltf_images: list[dict] = []
        gltf_textures: list[dict] = []
        gltf_meshes: list[dict] = []
        gltf_nodes: list[dict] = []

        def append_bin(data: bytes, target: int | None = None) -> int:
            nonlocal bin_len
            # 4-byte align
            pad = (4 - (bin_len % 4)) % 4
            if pad:
                bin_chunks.append(b"\x00" * pad)
                bin_len += pad
            offset = bin_len
            bin_chunks.append(data)
            bin_len += len(data)
            bv: dict = {
                "buffer": 0,
                "byteOffset": offset,
                "byteLength": len(data),
            }
            if target is not None:
                bv["target"] = target
            idx = len(buffer_views)
            buffer_views.append(bv)
            return idx

        # Pack images & textures
        samplers = [
            {
                "magFilter": 9729,  # LINEAR
                "minFilter": 9987,  # LINEAR_MIPMAP_LINEAR
                "wrapS": 10497,     # REPEAT
                "wrapT": 10497,     # REPEAT
            }
        ]
        for img_name, png_bytes in self.images:
            bv_idx = append_bin(png_bytes)
            img_idx = len(gltf_images)
            gltf_images.append({
                "name": img_name,
                "bufferView": bv_idx,
                "mimeType": "image/png",
            })
            gltf_textures.append({
                "sampler": 0,
                "source": img_idx,
            })

        total_verts = 0
        total_tris = 0

        for mesh_name, prim_map in self.meshes.items():
            primitives: list[dict] = []
            for mat_idx, acc in prim_map.items():
                if not acc.indices:
                    continue
                pos_arr = np.asarray(acc.positions, dtype=np.float32)
                nrm_arr = np.asarray(acc.normals, dtype=np.float32)
                uv_arr = np.asarray(acc.uvs, dtype=np.float32)

                max_idx = len(acc.positions) - 1
                if max_idx <= 65535:
                    idx_arr = np.asarray(acc.indices, dtype=np.uint16)
                    idx_comp = 5123  # UNSIGNED_SHORT
                else:
                    idx_arr = np.asarray(acc.indices, dtype=np.uint32)
                    idx_comp = 5125  # UNSIGNED_INT

                total_verts += len(pos_arr)
                total_tris += len(idx_arr) // 3

                bv_pos = append_bin(pos_arr.tobytes(), target=34962)
                bv_nrm = append_bin(nrm_arr.tobytes(), target=34962)
                bv_uv = append_bin(uv_arr.tobytes(), target=34962)
                bv_idx = append_bin(idx_arr.tobytes(), target=34963)

                pmin = pos_arr.min(axis=0).tolist()
                pmax = pos_arr.max(axis=0).tolist()

                acc_pos = len(accessors)
                accessors.append({
                    "bufferView": bv_pos,
                    "componentType": 5126,  # FLOAT
                    "count": len(pos_arr),
                    "type": "VEC3",
                    "min": [float(v) for v in pmin],
                    "max": [float(v) for v in pmax],
                })
                acc_nrm = len(accessors)
                accessors.append({
                    "bufferView": bv_nrm,
                    "componentType": 5126,
                    "count": len(nrm_arr),
                    "type": "VEC3",
                })
                acc_uv = len(accessors)
                accessors.append({
                    "bufferView": bv_uv,
                    "componentType": 5126,
                    "count": len(uv_arr),
                    "type": "VEC2",
                })
                acc_idx = len(accessors)
                accessors.append({
                    "bufferView": bv_idx,
                    "componentType": idx_comp,
                    "count": len(idx_arr),
                    "type": "SCALAR",
                })

                primitives.append({
                    "attributes": {
                        "POSITION": acc_pos,
                        "NORMAL": acc_nrm,
                        "TEXCOORD_0": acc_uv,
                    },
                    "indices": acc_idx,
                    "material": mat_idx,
                })

            if primitives:
                m_idx = len(gltf_meshes)
                gltf_meshes.append({"name": mesh_name, "primitives": primitives})
                gltf_nodes.append({"name": mesh_name, "mesh": m_idx})

        # Pad binary buffer to 4-byte boundary
        pad_end = (4 - (bin_len % 4)) % 4
        if pad_end:
            bin_chunks.append(b"\x00" * pad_end)
            bin_len += pad_end
        bin_blob = b"".join(bin_chunks)

        used_exts = []
        if any("extensions" in m and "KHR_materials_emissive_strength" in m["extensions"] for m in self.materials):
            used_exts.append("KHR_materials_emissive_strength")

        gltf: dict = {
            "asset": {
                "version": "2.0",
                "generator": "caty-erhard-map/build_torre_arbol_penthouse_3d.py",
            },
            "scene": 0,
            "scenes": [{"name": "TorreArbolPenthouse", "nodes": list(range(len(gltf_nodes)))}],
            "nodes": gltf_nodes,
            "meshes": gltf_meshes,
            "materials": self.materials,
            "textures": gltf_textures,
            "images": gltf_images,
            "samplers": samplers,
            "buffers": [{"byteLength": len(bin_blob)}],
            "bufferViews": buffer_views,
            "accessors": accessors,
        }
        if used_exts:
            gltf["extensionsUsed"] = used_exts

        json_bytes = json.dumps(gltf, separators=(",", ":")).encode("utf-8")
        json_pad = (4 - (len(json_bytes) % 4)) % 4
        json_bytes += b" " * json_pad

        total_length = 12 + 8 + len(json_bytes) + 8 + len(bin_blob)
        header = struct.pack("<III", 0x46546C67, 2, total_length)  # 'glTF', v2
        json_chunk = struct.pack("<II", len(json_bytes), 0x4E4F534A) + json_bytes
        bin_chunk = struct.pack("<II", len(bin_blob), 0x004E4942) + bin_blob

        out_path.write_bytes(header + json_chunk + bin_chunk)
        return total_verts, total_tris, total_length


# ---------------------------------------------------------------------------
# Build Torre Árbol Penthouse Schematic Interior Model
# ---------------------------------------------------------------------------

def build_penthouse() -> None:
    g = GLTFBuilder()

    # Procedural textures (compact seamless PNGs embedded in GLB)
    tex_marble = g.add_image("Tex_EmperadorMarble", make_emperador_marble_png(384))
    tex_walnut = g.add_image("Tex_SmokedWalnut", make_walnut_planks_png(384))
    tex_paver = g.add_image("Tex_TerracePaver", make_terrace_paver_png(256))
    tex_concrete = g.add_image("Tex_ConcreteColumn", make_concrete_png(256))

    # Materials matched to real photos & Caty's architectural palette (#1F2A44 / #F7F3EC / #E6D9C6 / #2E2A27 / #A88B5C)
    g.add_material("Floor_Emperador", "ffffff", roughness=0.14, metallic=0.06, texture_idx=tex_marble)
    g.add_material("Floor_Walnut", "ffffff", roughness=0.38, metallic=0.0, texture_idx=tex_walnut)
    g.add_material("Floor_Terrace", "ffffff", roughness=0.78, metallic=0.0, texture_idx=tex_paver)
    g.add_material("Floor_BathStone", "dad2c6", roughness=0.36, metallic=0.0)

    g.add_material("Wall_Plaster", "ebe5dc", roughness=0.84)
    g.add_material("Wall_Greige", "d2c8b8", roughness=0.80)
    g.add_material("Wall_CutCap", "1f2a44", roughness=0.62)
    g.add_material("Slab_Obsidian", "1f2a44", roughness=0.52, metallic=0.16)
    g.add_material("Trim_Gold", "a88b5c", roughness=0.32, metallic=0.78)

    # Roof cutaway crown & exterior Torre Árbol shaft materials
    g.add_material("Roof_Stone", "eee7dc", roughness=0.58)
    g.add_material("Roof_Cornice", "1f2a44", roughness=0.42, metallic=0.18)
    g.add_material("Roof_TrimChampagne", "a88b5c", roughness=0.26, metallic=0.82)
    g.add_material("Roof_SkylightGlass", "7a9bb2", roughness=0.06, metallic=0.12, alpha=0.34, double_sided=True)

    g.add_material("Tower_Precast", "ebe3d6", roughness=0.56)
    g.add_material("Tower_PrecastShade", "d7cbb8", roughness=0.62)
    g.add_material("Tower_SoffitWood", "8d6a4c", roughness=0.48)
    g.add_material("Tower_MullionNavy", "1f2a44", roughness=0.36, metallic=0.32)
    g.add_material("Tower_InteriorCore", "1a2232", roughness=0.78)
    g.add_material("Tower_InteriorWall", "dcd3c4", roughness=0.82)
    g.add_material("Tower_InteriorDim", "2d3544", roughness=0.75)
    g.add_material("Tower_ReflectiveGlass", "6a88a0", roughness=0.08, metallic=0.18, alpha=0.32, double_sided=True)
    g.add_material("Tower_WarmBayGlow", "fff3dc", roughness=0.22, emission_hex="f7dfb2", emission_strength=2.25)
    g.add_material("Tower_SoftBayGlow", "f2e2c8", roughness=0.30, emission_hex="ebd09e", emission_strength=1.15)
    g.add_material("Tower_LobbyGlow", "fff5e2", roughness=0.18, emission_hex="fae5be", emission_strength=2.45)
    g.add_material("Arboleda_PlazaStone", "dfd5c4", roughness=0.72)
    g.add_material("Arboleda_RoadAsphalt", "343b46", roughness=0.86)
    g.add_material("Arboleda_ParkGround", "455d46", roughness=0.90)
    g.add_material("Arboleda_ValleyGround", "3a4b44", roughness=0.94)
    g.add_material("Water_Pool", "3f7484", roughness=0.06, metallic=0.22)
    g.add_material("Foliage_CanopyDark", "2c4730", roughness=0.82)

    g.add_material("Wood_SmokedOak", "3b3835", roughness=0.46)
    g.add_material("Wood_Walnut", "8d5e3b", roughness=0.44)
    g.add_material("Wood_TaupeDoor", "b8a690", roughness=0.52)
    g.add_material("Cabinet_Taupe", "dbd0c0", roughness=0.42)
    g.add_material("Quartz_White", "f6f3ed", roughness=0.18)
    g.add_material("Travertine_Light", "dcd2c0", roughness=0.68)
    g.add_material("Concrete_Column", "ffffff", roughness=0.74, texture_idx=tex_concrete)

    g.add_material("Metal_Steel", "aeb5ba", roughness=0.25, metallic=0.85)
    g.add_material("Metal_Aluminum", "d4d8da", roughness=0.30, metallic=0.68)
    g.add_material("Metal_Brass", "cba977", roughness=0.24, metallic=0.88)
    g.add_material("Metal_DarkBronze", "353431", roughness=0.38, metallic=0.74)

    g.add_material("Pergola_White", "efede8", roughness=0.44)
    g.add_material("Glass_Curtain", "8fb5c7", roughness=0.06, metallic=0.12, alpha=0.22, double_sided=True)
    g.add_material("Glass_Railing", "93b8c8", roughness=0.08, metallic=0.10, alpha=0.30, double_sided=True)
    g.add_material("Mirror_Glass", "d4dce2", roughness=0.06, metallic=0.92)

    g.add_material("Porcelain_Tub", "f9f8f4", roughness=0.14)
    g.add_material("Fabric_Linen", "eae1d4", roughness=0.88)
    g.add_material("Fabric_Sand", "c9baa5", roughness=0.86)
    g.add_material("Rug_Wool", "d4cbbe", roughness=0.92)
    g.add_material("Stone_DarkTable", "3a3531", roughness=0.26, metallic=0.06)

    g.add_material("Foliage_Lush", "365934", roughness=0.78)
    g.add_material("Foliage_Highlight", "4d7645", roughness=0.74)
    g.add_material("Soil_Dark", "2c241d", roughness=0.95)

    g.add_material("LED_WarmStrip", "fff3d6", roughness=0.2, emission_hex="ffe4b5", emission_strength=2.2)
    g.add_material("Lamp_WarmGlow", "ffebc2", roughness=0.25, emission_hex="ffd896", emission_strength=1.8)

    # Stylized distant horizon context (Sierra Madre & San Pedro skyline)
    g.add_material("Horizon_SierraNear", "4a5f58", roughness=0.92, double_sided=True)
    g.add_material("Horizon_SierraFar", "586e84", roughness=0.94, double_sided=True)
    g.add_material("Horizon_CityTower", "46556b", roughness=0.48, metallic=0.28)
    g.add_material("Horizon_Helicon", "537086", roughness=0.24, metallic=0.42)
    g.add_material("Horizon_CityGlow", "e6d1ae", roughness=0.30, emission_hex="ebd3aa", emission_strength=0.75)

    H = 3.18  # Interior wall height datum (meters)
    ARCH = "Penthouse_Architecture"
    FURN = "Penthouse_Staging"
    GLASS = "Penthouse_Glazing"
    ROOF = "RoofCutawayGroup"
    TOWER = "TowerExteriorShell"
    CTX = "SanPedro_HorizonContext"

    def wall(x0: float, x1: float, z0: float, z1: float, mat: str = "Wall_Plaster", h: float = H) -> None:
        g.add_box(ARCH, x0, x1, 0.0, h, z0, z1, mat, top_mat="Wall_CutCap")

    # 1. Obsidian Architectural Base Platform + Brushed-Gold Perimeter Reveal
    g.add_box(ARCH, -13.0, 13.0, -0.54, -0.05, -9.0, 9.0, "Slab_Obsidian")
    g.add_box(ARCH, -13.05, 13.05, -0.12, -0.05, 8.96, 9.05, "Trim_Gold")
    g.add_box(ARCH, -13.05, 13.05, -0.12, -0.05, -9.05, -8.96, "Trim_Gold")
    g.add_box(ARCH, -13.05, -12.96, -0.12, -0.05, -9.0, 9.0, "Trim_Gold")
    g.add_box(ARCH, 12.96, 13.05, -0.12, -0.05, -9.0, 9.0, "Trim_Gold")

    # 2. Floor Zones (faithful to real photos)
    # Social Gallery + Kitchen + Elevator Vestibule -> Polished Dark Emperador Marble
    g.add_box(ARCH, -5.5, 8.2, -0.05, 0.0, -4.5, 4.6, "Floor_Emperador", uv_scale=0.30)
    g.add_box(ARCH, -2.7, 2.7, -0.05, 0.0, -8.7, -4.5, "Floor_Emperador", uv_scale=0.30)
    # Primary Bedroom + Dressing Hall -> Dark Smoked-Walnut Planks
    g.add_box(ARCH, -12.6, -5.5, -0.05, 0.0, -0.4, 4.6, "Floor_Walnut", uv_scale=0.38)
    g.add_box(ARCH, -9.6, -5.5, -0.05, 0.0, -4.6, -0.4, "Floor_Walnut", uv_scale=0.38)
    # Primary Panoramic Bath -> Light Travertine Stone
    g.add_box(ARCH, -12.6, -9.6, -0.05, 0.0, -4.6, -0.4, "Floor_BathStone", uv_scale=0.30)
    # Secondary Bedrooms (NW & NE) -> Dark Smoked-Walnut Planks
    g.add_box(ARCH, -12.6, -7.2, -0.05, 0.0, -8.7, -4.6, "Floor_Walnut", uv_scale=0.38)
    g.add_box(ARCH, 2.7, 8.2, -0.05, 0.0, -8.7, -4.5, "Floor_Walnut", uv_scale=0.38)
    # Guest Powder & Service Core
    g.add_box(ARCH, -7.2, -2.7, -0.05, 0.0, -8.7, -4.5, "Floor_BathStone", uv_scale=0.30)
    # Wrap-Around Terrace (South + East L-shape) -> Matte Warm-Gray Porcelain Pavers
    g.add_box(ARCH, -12.7, 12.7, -0.06, -0.01, 4.6, 8.85, "Floor_Terrace", uv_scale=0.28)
    g.add_box(ARCH, 8.2, 12.7, -0.06, -0.01, -4.7, 4.6, "Floor_Terrace", uv_scale=0.28)

    # 3. Direct Private Elevator Vestibule (Photo 06)
    wall(-2.7, -2.45, -8.65, -4.5, "Wood_SmokedOak")
    wall(2.45, 2.7, -8.65, -4.5, "Wood_SmokedOak")
    wall(-2.7, -1.2, -8.75, -8.52, "Wall_Plaster")
    wall(1.2, 2.7, -8.75, -8.52, "Wall_Plaster")
    g.add_window_wall_z(ARCH, GLASS, -1.2, 1.2, -8.62, 0.0, H, mullions=2)
    # Dual brushed stainless-steel elevator doors facing each other
    for side_x, inward in ((-2.45, 0.05), (2.45, -0.05)):
        x_a, x_b = min(side_x, side_x + inward), max(side_x, side_x + inward)
        g.add_box(ARCH, x_a - 0.02, x_b + 0.02, 0.0, 2.42, -7.45, -5.85, "Metal_DarkBronze")
        g.add_box(ARCH, x_a, x_b, 0.0, 2.34, -7.36, -6.66, "Metal_Steel")
        g.add_box(ARCH, x_a, x_b, 0.0, 2.34, -6.64, -5.94, "Metal_Steel")
    # Access card reader detail on right vestibule wall (Photo 06)
    g.add_box(ARCH, 2.38, 2.45, 1.18, 1.42, -5.35, -5.20, "Metal_DarkBronze")
    wall(-2.7, -1.75, -4.55, -4.32, "Wall_Plaster")
    wall(1.75, 2.7, -4.55, -4.32, "Wall_Plaster")

    # 4. Kitchen & Open Social Gallery (Photos 01 & 03)
    wall(-5.55, -2.7, -4.55, -4.32, "Wall_Plaster")
    wall(2.7, 8.25, -4.55, -4.32, "Wall_Plaster")
    wall(-5.65, -5.42, -4.55, -2.55, "Wall_Plaster")
    wall(-5.65, -5.42, -1.15, 4.6, "Wall_Greige")

    # Signature Exposed Raw Concrete Cylindrical Column (Photos 01 & 03)
    g.add_cylinder(ARCH, 3.15, 2.35, 0.0, H, 0.42, "Concrete_Column", segments=28)

    # Kitchen Cabinetry Run (z = -4.30..-3.62, x = -5.35..1.65)
    g.add_box(FURN, -5.35, -4.45, 0.0, 2.58, -4.30, -3.62, "Wood_Walnut")
    g.add_box(FURN, -4.45, 0.65, 0.0, 0.88, -4.30, -3.62, "Wood_Walnut")
    g.add_box(FURN, -4.45, 0.65, 0.88, 0.94, -4.30, -3.58, "Quartz_White")
    g.add_box(FURN, -4.45, 0.65, 0.94, 1.56, -4.31, -4.27, "Cabinet_Taupe")
    g.add_box(FURN, -3.15, -2.25, 0.94, 0.96, -4.16, -3.72, "Slab_Obsidian")
    g.add_cylinder(FURN, -0.85, -4.08, 0.94, 1.24, 0.018, "Metal_Steel", segments=12)
    # Brushed stainless range hood
    g.add_box(FURN, -3.12, -2.28, 1.62, 1.72, -4.28, -3.76, "Metal_Steel")
    g.add_box(FURN, -2.88, -2.52, 1.72, 2.52, -4.28, -3.98, "Metal_Steel")
    # Matte warm-taupe upper cabinets
    g.add_box(FURN, -4.35, -3.28, 1.58, 2.50, -4.30, -3.88, "Cabinet_Taupe")
    g.add_box(FURN, -2.12, 0.65, 1.58, 2.50, -4.30, -3.88, "Cabinet_Taupe")
    # Right tall walnut integrated pantry/fridge tower
    g.add_box(FURN, 0.65, 1.65, 0.0, 2.58, -4.30, -3.62, "Wood_Walnut")

    # Iconic Long Waterfall White Quartz Kitchen Island (Photo 01 & 03)
    ix0, ix1, iz0, iz1 = -3.85, 1.55, -2.05, -0.88
    g.add_box(FURN, ix0, ix1, 0.88, 0.95, iz0, iz1, "Quartz_White")
    g.add_box(FURN, ix0, ix0 + 0.08, 0.0, 0.95, iz0, iz1, "Quartz_White")
    g.add_box(FURN, ix1 - 0.08, ix1, 0.0, 0.95, iz0, iz1, "Quartz_White")
    g.add_box(FURN, ix0 + 0.08, ix1 - 0.08, 0.06, 0.88, iz0 + 0.04, iz1 - 0.26, "Wood_Walnut")
    g.add_box(FURN, ix0 + 0.08, -1.15, 0.06, 0.88, iz1 - 0.26, iz1 - 0.03, "Wood_Walnut")
    # Right front open wooden cubby grid (2 rows x 5 bays, Photo 01 signature detail)
    cubby_x0, cubby_x1 = -1.15, ix1 - 0.08
    g.add_box(FURN, cubby_x0, cubby_x1, 0.06, 0.11, iz1 - 0.28, iz1 - 0.03, "Wood_Walnut")
    g.add_box(FURN, cubby_x0, cubby_x1, 0.45, 0.49, iz1 - 0.28, iz1 - 0.03, "Wood_Walnut")
    for k in range(6):
        cx_div = cubby_x0 + (cubby_x1 - cubby_x0) * (k / 5.0)
        g.add_box(FURN, cx_div - 0.02, cx_div + 0.02, 0.06, 0.88, iz1 - 0.28, iz1 - 0.03, "Wood_Walnut")

    # Floating Linear Warm LED Light Strips at ceiling datum
    g.add_box(ARCH, -4.2, 1.9, H - 0.06, H - 0.01, -2.75, -2.63, "LED_WarmStrip")
    g.add_box(ARCH, 3.6, 7.1, H - 0.06, H - 0.01, -2.18, -2.08, "LED_WarmStrip")

    # 5. Sweeping Panoramic Floor-to-Ceiling Curtain Walls & Sliding Terrace Doors (Photos 01, 02, 03)
    g.add_window_wall_z(ARCH, GLASS, -5.42, -0.4, 4.6, 0.0, H, mullions=4)
    wall(-0.4, 0.22, 4.46, 4.72, "Wall_Greige")
    g.add_window_wall_z(ARCH, GLASS, 0.22, 3.85, 4.6, 0.0, H, mullions=2)
    wall(3.85, 4.42, 4.46, 4.72, "Wall_Greige")
    g.add_window_wall_z(ARCH, GLASS, 4.42, 8.2, 4.6, 0.0, H, mullions=2)

    g.add_window_wall_x(ARCH, GLASS, 8.2, -4.32, 0.4, 0.0, H, mullions=4)
    wall(8.08, 8.32, 0.4, 0.92, "Wall_Greige")
    g.add_window_wall_x(ARCH, GLASS, 8.2, 0.92, 4.6, 0.0, H, mullions=2)

    # 6. Schematic Architectural Staging in Corner Salon & Dining Gallery
    # 8-seat dining table
    g.add_box(FURN, 3.95, 6.85, 0.72, 0.78, -2.75, -1.55, "Stone_DarkTable")
    g.add_box(FURN, 4.45, 4.68, 0.0, 0.72, -2.42, -1.88, "Wood_Walnut")
    g.add_box(FURN, 6.12, 6.35, 0.0, 0.72, -2.42, -1.88, "Wood_Walnut")
    for cx in (4.35, 5.05, 5.75, 6.45):
        for cz, back_dz in ((-2.98, -0.22), (-1.32, 0.22)):
            g.add_box(FURN, cx - 0.22, cx + 0.22, 0.42, 0.48, cz - 0.22, cz + 0.22, "Fabric_Sand")
            g.add_box(FURN, cx - 0.22, cx + 0.22, 0.42, 0.84, min(cz, cz + back_dz), max(cz, cz + back_dz), "Fabric_Sand")
            for dx in (-0.18, 0.17):
                for dz in (-0.16, 0.15):
                    g.add_box(FURN, cx + dx - 0.02, cx + dx + 0.02, 0.0, 0.42, cz + dz - 0.02, cz + dz + 0.02, "Metal_DarkBronze")

    # Living Lounge
    g.add_box(FURN, 3.15, 7.45, 0.005, 0.025, 0.35, 3.85, "Rug_Wool")
    g.add_box(FURN, 3.45, 6.75, 0.12, 0.44, 0.55, 1.55, "Fabric_Linen")
    g.add_box(FURN, 3.45, 6.75, 0.44, 0.78, 0.55, 0.80, "Fabric_Linen")
    g.add_box(FURN, 6.05, 7.05, 0.12, 0.44, 1.55, 3.25, "Fabric_Linen")
    g.add_box(FURN, 6.80, 7.05, 0.44, 0.78, 1.55, 3.25, "Fabric_Linen")
    g.add_box(FURN, 3.50, 6.70, 0.025, 0.12, 0.60, 1.50, "Wood_Walnut")
    g.add_box(FURN, 6.10, 7.00, 0.025, 0.12, 1.50, 3.20, "Wood_Walnut")
    # Dark travertine coffee table + brass accent bowl
    g.add_box(FURN, 4.25, 5.55, 0.04, 0.34, 1.95, 2.95, "Stone_DarkTable")
    g.add_cylinder(FURN, 4.85, 2.45, 0.34, 0.41, 0.19, "Metal_Brass", segments=18)
    for ax in (3.55, 4.75):
        g.add_box(FURN, ax - 0.38, ax + 0.38, 0.14, 0.42, 3.22, 3.82, "Fabric_Sand")
        g.add_box(FURN, ax - 0.38, ax + 0.38, 0.42, 0.74, 3.62, 3.82, "Fabric_Sand")

    # 7. Wrap-Around Pergola Terrace (Photos 02 & 05)
    planter_h = 0.76
    g.add_box(ARCH, -12.75, 12.75, 0.0, planter_h, 8.28, 8.90, "Travertine_Light")
    g.add_box(ARCH, 12.12, 12.75, 0.0, planter_h, -4.75, 8.28, "Travertine_Light")
    g.add_box(ARCH, -12.75, -12.18, 0.0, planter_h, 4.60, 8.28, "Travertine_Light")
    g.add_box(ARCH, 8.20, 12.75, 0.0, planter_h, -4.75, -4.22, "Travertine_Light")
    g.add_box(ARCH, -12.55, 12.55, planter_h - 0.06, planter_h + 0.01, 8.40, 8.78, "Soil_Dark")
    g.add_box(ARCH, 12.24, 12.62, planter_h - 0.06, planter_h + 0.01, -4.55, 8.40, "Soil_Dark")

    # Frameless glass balustrade + slim handrail
    g.add_box(GLASS, -12.65, 12.65, planter_h, 1.18, 8.80, 8.84, "Glass_Railing")
    g.add_box(GLASS, 12.62, 12.66, planter_h, 1.18, -4.65, 8.82, "Glass_Railing")
    g.add_box(GLASS, -12.68, -12.64, planter_h, 1.18, 4.65, 8.82, "Glass_Railing")
    g.add_box(ARCH, -12.67, 12.67, 1.18, 1.21, 8.79, 8.85, "Metal_Aluminum")
    g.add_box(ARCH, 12.61, 12.67, 1.18, 1.21, -4.67, 8.85, "Metal_Aluminum")

    # Lush sculpted shrubs along perimeter planters (Photo 02 detail)
    rng = np.random.default_rng(303)
    for px in np.linspace(-11.8, 11.8, 22):
        r = float(rng.uniform(0.28, 0.44))
        h_s = float(rng.uniform(0.26, 0.44))
        m_f = "Foliage_Lush" if int(round(px * 10)) % 2 == 0 else "Foliage_Highlight"
        g.add_ellipsoid(FURN, float(px), planter_h + h_s * 0.65, 8.58, r * 1.25, h_s, r * 0.72, m_f, 10, 7)
    for pz in np.linspace(-3.8, 7.6, 12):
        r = float(rng.uniform(0.28, 0.42))
        h_s = float(rng.uniform(0.26, 0.42))
        m_f = "Foliage_Lush" if int(round(pz * 10)) % 2 == 0 else "Foliage_Highlight"
        g.add_ellipsoid(FURN, 12.42, planter_h + h_s * 0.65, float(pz), r * 0.72, h_s, r * 1.25, m_f, 10, 7)

    # Crisp White Slatted Architectural Pergola over South-East Terrace (Photo 02)
    perg_y = 2.98
    perg_cols = [
        (0.6, 8.12), (4.6, 8.12), (8.6, 8.12), (11.92, 8.12),
        (11.92, 4.65), (11.92, 1.25), (11.92, -2.25),
    ]
    for cx, cz in perg_cols:
        g.add_box(ARCH, cx - 0.08, cx + 0.08, 0.0, perg_y, cz - 0.08, cz + 0.08, "Pergola_White")
    g.add_box(ARCH, 0.52, 12.0, perg_y, perg_y + 0.18, 8.04, 8.20, "Pergola_White")
    g.add_box(ARCH, 0.52, 12.0, perg_y, perg_y + 0.18, 4.62, 4.78, "Pergola_White")
    g.add_box(ARCH, 11.84, 12.0, perg_y, perg_y + 0.18, -2.33, 8.20, "Pergola_White")
    g.add_box(ARCH, 8.22, 8.38, perg_y, perg_y + 0.18, -2.33, 4.78, "Pergola_White")
    for sx in np.linspace(0.85, 11.65, 28):
        g.add_box(ARCH, float(sx) - 0.035, float(sx) + 0.035, perg_y + 0.03, perg_y + 0.14, 4.78, 8.04, "Pergola_White")
    for sz in np.linspace(-2.05, 4.45, 18):
        g.add_box(ARCH, 8.38, 11.84, perg_y + 0.03, perg_y + 0.14, float(sz) - 0.035, float(sz) + 0.035, "Pergola_White")

    # Outdoor Terrace Lounge under Pergola
    g.add_box(FURN, 2.2, 5.2, 0.12, 0.42, 6.25, 7.15, "Fabric_Sand")
    g.add_box(FURN, 2.2, 5.2, 0.42, 0.72, 6.95, 7.15, "Fabric_Sand")
    g.add_box(FURN, 3.1, 4.3, 0.04, 0.34, 5.35, 6.02, "Travertine_Light")
    for lz in (0.4, 2.2):
        g.add_box(FURN, 9.45, 11.15, 0.12, 0.36, lz - 0.38, lz + 0.38, "Fabric_Sand")
        g.add_box(FURN, 9.45, 9.85, 0.36, 0.62, lz - 0.38, lz + 0.38, "Fabric_Sand")
    g.add_cylinder(FURN, 10.3, 1.3, 0.0, 0.42, 0.32, "Travertine_Light", segments=16)

    # 8. Primary Suite Wing: Bedroom (07), Dressing Hall (08), Panoramic Bath (09)
    wall(-12.75, -12.52, -8.75, -5.6, "Wall_Plaster")
    g.add_window_wall_x(ARCH, GLASS, -12.62, -5.6, -4.6, 0.0, H, mullions=1)
    wall(-12.75, -12.52, -4.6, -3.55, "Wall_Plaster")
    g.add_window_wall_x(ARCH, GLASS, -12.62, -3.55, -0.95, 0.0, H, mullions=2)
    wall(-12.75, -12.52, -0.95, 0.4, "Wall_Plaster")
    g.add_window_wall_x(ARCH, GLASS, -12.62, 0.4, 3.8, 0.0, H, mullions=2)
    wall(-12.75, -12.52, 3.8, 4.65, "Wall_Plaster")
    wall(-12.75, -11.4, 4.48, 4.72, "Wall_Plaster")
    g.add_window_wall_z(ARCH, GLASS, -11.4, -6.5, 4.6, 0.0, H, mullions=3)
    wall(-6.5, -5.42, 4.48, 4.72, "Wall_Plaster")

    wall(-12.55, -9.4, -0.52, -0.30, "Wall_Plaster")
    wall(-7.1, -5.42, -0.52, -0.30, "Wall_Plaster")
    wall(-9.72, -9.50, -4.55, -3.15, "Wall_Plaster")
    wall(-9.72, -9.50, -1.45, -0.30, "Wall_Plaster")
    # Warm taupe double doors slightly open (Photo 08)
    g.add_box(FURN, -9.50, -8.72, 0.0, 2.42, -3.15, -3.08, "Wood_TaupeDoor")
    g.add_box(FURN, -9.50, -8.82, 0.0, 2.42, -1.52, -1.45, "Wood_TaupeDoor")
    wall(-12.55, -5.42, -4.72, -4.50, "Wall_Plaster")

    # Primary Bedroom Furniture
    g.add_box(FURN, -10.85, -7.85, 0.0, 1.32, -0.28, -0.18, "Wood_Walnut")
    g.add_box(FURN, -10.45, -8.25, 0.14, 0.42, -0.18, 2.02, "Wood_Walnut")
    g.add_box(FURN, -10.35, -8.35, 0.42, 0.64, -0.12, 1.94, "Fabric_Linen")
    g.add_box(FURN, -10.35, -8.35, 0.64, 0.69, 1.15, 1.94, "Fabric_Sand")
    g.add_box(FURN, -10.22, -9.40, 0.64, 0.80, -0.04, 0.36, "Fabric_Linen")
    g.add_box(FURN, -9.30, -8.48, 0.64, 0.80, -0.04, 0.36, "Fabric_Linen")
    for nx in (-11.15, -7.55):
        g.add_box(FURN, nx - 0.32, nx + 0.32, 0.28, 0.50, -0.18, 0.34, "Wood_Walnut")
        g.add_ellipsoid(FURN, nx, 0.64, 0.08, 0.11, 0.12, 0.11, "Lamp_WarmGlow", 12, 8)
    g.add_box(FURN, -11.4, -7.3, 0.005, 0.022, 0.4, 3.15, "Rug_Wool")
    g.add_box(FURN, -10.15, -8.55, 0.16, 0.44, 2.25, 2.72, "Fabric_Sand")

    # Dressing Hall / Walk-In Closet (Photo 08)
    g.add_box(FURN, -9.25, -6.35, 0.0, 2.52, -4.48, -3.90, "Wood_Walnut")
    g.add_box(FURN, -6.22, -5.66, 0.0, 2.52, -3.90, -2.62, "Wood_Walnut")
    g.add_box(ARCH, -8.55, -8.49, 0.25, 2.38, -3.91, -3.88, "LED_WarmStrip")
    g.add_box(ARCH, -7.05, -6.99, 0.25, 2.38, -3.91, -3.88, "LED_WarmStrip")
    g.add_box(FURN, -8.15, -7.05, 0.0, 0.86, -2.75, -1.95, "Wood_Walnut")
    g.add_box(FURN, -8.18, -7.02, 0.86, 0.90, -2.78, -1.92, "Quartz_White")

    # Primary Panoramic Bathroom (Photo 09)
    g.add_freestanding_tub(FURN, -11.82, -2.25, length_z=1.78, width_x=0.84, height=0.58)
    g.add_box(FURN, -12.35, -9.90, 0.26, 0.82, -4.48, -3.88, "Wood_Walnut")
    g.add_box(FURN, -12.38, -9.88, 0.82, 0.88, -4.48, -3.86, "Quartz_White")
    g.add_box(ARCH, -12.20, -10.05, 1.10, 2.25, -4.49, -4.44, "Mirror_Glass")
    g.add_box(ARCH, -12.22, -10.03, 1.08, 1.12, -4.49, -4.45, "LED_WarmStrip")
    g.add_box(GLASS, -10.85, -10.81, 0.0, 2.35, -1.55, -0.55, "Glass_Railing")
    g.add_cylinder(ARCH, -10.25, -0.95, 2.45, 2.52, 0.16, "Metal_Steel", segments=16)

    # 9. Secondary Bedrooms (Recámara 2 NW & Recámara 3 NE) + Guest Powder Room
    wall(-12.75, -10.9, -8.75, -8.52, "Wall_Plaster")
    g.add_window_wall_z(ARCH, GLASS, -10.9, -8.3, -8.62, 0.0, H, mullions=2)
    wall(-8.3, -2.7, -8.75, -8.52, "Wall_Plaster")
    wall(2.7, 4.4, -8.75, -8.52, "Wall_Plaster")
    g.add_window_wall_z(ARCH, GLASS, 4.4, 7.1, -8.62, 0.0, H, mullions=2)
    wall(7.1, 8.32, -8.75, -8.52, "Wall_Plaster")
    wall(8.08, 8.32, -8.75, -7.2, "Wall_Plaster")
    g.add_window_wall_x(ARCH, GLASS, 8.2, -7.2, -5.2, 0.0, H, mullions=2)
    wall(8.08, 8.32, -5.2, -4.32, "Wall_Plaster")
    wall(-7.35, -7.12, -8.65, -4.60, "Wall_Plaster")
    wall(-5.25, -5.05, -8.65, -4.60, "Wall_Plaster")

    g.add_box(FURN, -11.45, -9.65, 0.14, 0.56, -8.25, -6.25, "Fabric_Linen")
    g.add_box(FURN, -11.45, -9.65, 0.56, 0.62, -6.95, -6.25, "Fabric_Sand")
    g.add_box(FURN, -11.55, -9.55, 0.0, 1.15, -8.42, -8.25, "Wood_Walnut")
    g.add_box(FURN, -8.55, -7.45, 0.0, 2.35, -8.48, -7.92, "Wood_Walnut")

    g.add_box(FURN, 4.65, 6.45, 0.14, 0.56, -8.25, -6.25, "Fabric_Linen")
    g.add_box(FURN, 4.65, 6.45, 0.56, 0.62, -6.95, -6.25, "Fabric_Sand")
    g.add_box(FURN, 4.55, 6.55, 0.0, 1.15, -8.42, -8.25, "Wood_Walnut")
    g.add_box(FURN, 2.85, 3.65, 0.0, 2.35, -8.48, -7.65, "Wood_Walnut")

    g.add_box(FURN, -4.85, -3.25, 0.25, 0.82, -8.42, -7.85, "Wood_Walnut")
    g.add_box(FURN, -4.88, -3.22, 0.82, 0.88, -8.42, -7.83, "Quartz_White")

    # 10. Removable Architectural Penthouse Roof / Ceiling Slab Group (RoofCutawayGroup)
    # Cleanly separated node so Three.js smoothly lifts & fades the roof in Maqueta / Cutaway mode.
    roof_y0 = H + 0.01
    roof_y1 = H + 0.44
    # Main interior ceiling/roof slab (covers interior footprint, leaving south-east pergola terrace open)
    g.add_box(ROOF, -12.88, 8.42, roof_y0, roof_y1, -8.88, 4.82, "Roof_Stone")
    # Overhanging Azul Tinta architectural fascia & cantilever cornice around perimeter
    g.add_box(ROOF, -13.12, 8.66, roof_y1 - 0.14, roof_y1 + 0.20, 4.62, 5.06, "Roof_Cornice")
    g.add_box(ROOF, -13.12, 8.66, roof_y1 - 0.14, roof_y1 + 0.20, -9.08, -8.64, "Roof_Cornice")
    g.add_box(ROOF, -13.12, -12.68, roof_y1 - 0.14, roof_y1 + 0.20, -8.64, 4.62, "Roof_Cornice")
    g.add_box(ROOF, 8.22, 8.66, roof_y1 - 0.14, roof_y1 + 0.20, -8.64, 4.62, "Roof_Cornice")
    # Subtle Champaña metallic drip-edge reveal lining the roof soffit
    g.add_box(ROOF, -13.15, 8.69, roof_y1 - 0.18, roof_y1 - 0.13, 5.02, 5.08, "Roof_TrimChampagne")
    g.add_box(ROOF, -13.15, 8.69, roof_y1 - 0.18, roof_y1 - 0.13, -9.10, -9.04, "Roof_TrimChampagne")
    g.add_box(ROOF, -13.15, -13.09, roof_y1 - 0.18, roof_y1 - 0.13, -9.06, 5.06, "Roof_TrimChampagne")
    g.add_box(ROOF, 8.63, 8.69, roof_y1 - 0.18, roof_y1 - 0.13, -9.06, 5.06, "Roof_TrimChampagne")
    # Low rooftop architectural parapet rim
    para_y1 = roof_y1 + 0.42
    g.add_box(ROOF, -12.82, 8.36, roof_y1, para_y1, 4.54, 4.78, "Roof_Stone")
    g.add_box(ROOF, -12.82, 8.36, roof_y1, para_y1, -8.82, -8.58, "Roof_Stone")
    g.add_box(ROOF, -12.82, -12.58, roof_y1, para_y1, -8.58, 4.54, "Roof_Stone")
    g.add_box(ROOF, 8.12, 8.36, roof_y1, para_y1, -8.58, 4.54, "Roof_Stone")
    # Architectural rooftop skylight clerestory over social gallery
    sky_y0, sky_y1 = roof_y1, roof_y1 + 0.26
    g.add_box(ROOF, -3.6, 5.4, sky_y0, sky_y1, -3.2, -2.98, "Roof_Cornice")
    g.add_box(ROOF, -3.6, 5.4, sky_y0, sky_y1, 2.28, 2.50, "Roof_Cornice")
    g.add_box(ROOF, -3.6, -3.38, sky_y0, sky_y1, -2.98, 2.28, "Roof_Cornice")
    g.add_box(ROOF, 5.18, 5.4, sky_y0, sky_y1, -2.98, 2.28, "Roof_Cornice")
    for sx in (-1.35, 0.90, 3.15):
        g.add_box(ROOF, sx - 0.05, sx + 0.05, sky_y0 + 0.12, sky_y1 + 0.01, -2.98, 2.28, "Roof_Cornice")
    g.add_box(ROOF, -3.38, 5.18, sky_y1 - 0.05, sky_y1 - 0.01, -2.98, 2.28, "Roof_SkylightGlass")
    # Discreet rooftop architectural mechanical screen (NW zone)
    g.add_box(ROOF, -10.8, -4.4, roof_y1, roof_y1 + 0.78, -7.7, -5.0, "Roof_Cornice")
    g.add_box(ROOF, -10.9, -4.3, roof_y1 + 0.76, roof_y1 + 0.86, -7.8, -4.9, "Roof_Stone")

    # 11. Torre Árbol Architectural Exterior Shaft, Recessed Lit Interiors & Arboleda Podium (TowerExteriorShell)
    # Schematic 36-level architectural rhythm with real recessed apartment bays behind reflective curtain glazing,
    # paired vertical limestone piers with central shadow reveal, stepped garden podium, pool terrace, and Arboleda park.
    tower_top_y = -0.54
    shaft_base_y = -68.0
    podium_base_y = -78.0
    ground_y = -78.4

    # Upper crown transfer collar under the penthouse deck
    g.add_box(TOWER, -12.6, 12.6, -1.25, tower_top_y, -8.6, 8.6, "Tower_MullionNavy")
    g.add_box(TOWER, -12.95, 12.95, -1.60, -1.25, -8.95, 8.95, "Tower_Precast")
    g.add_box(TOWER, -13.0, 13.0, -1.66, -1.58, -9.0, 9.0, "Roof_TrimChampagne")

    # Recessed central elevator/structural core (leaves real 2.6m deep perimeter apartment bays on all 4 sides!)
    g.add_box(TOWER, -8.4, 8.4, shaft_base_y, -1.60, -4.8, 4.8, "Tower_InteriorCore")

    # Continuous full-height reflective glazing curtain walls wrapping the recessed bays (parallax depth!)
    g.add_box(GLASS, -11.65, 11.65, shaft_base_y, -1.60, 7.62, 7.68, "Tower_ReflectiveGlass")
    g.add_box(GLASS, -11.65, 11.65, shaft_base_y, -1.60, -7.68, -7.62, "Tower_ReflectiveGlass")
    g.add_box(GLASS, 11.62, 11.68, shaft_base_y, -1.60, -7.65, 7.65, "Tower_ReflectiveGlass")
    g.add_box(GLASS, -11.68, -11.62, shaft_base_y, -1.60, -7.65, 7.65, "Tower_ReflectiveGlass")

    # Paired vertical limestone structural piers + signature central recessed Azul Tinta shadow reveal
    for px, pw in ((-12.05, 0.72), (-6.35, 0.54), (-1.10, 0.42), (0.68, 0.42), (5.81, 0.54), (11.33, 0.72)):
        g.add_box(TOWER, px, px + pw, shaft_base_y, -1.60, 7.52, 8.12, "Tower_Precast")
        g.add_box(TOWER, px, px + pw, shaft_base_y, -1.60, -8.12, -7.52, "Tower_Precast")
    # Deep central vertical shadow joint splitting the twin facade bays (iconic Torre Árbol cue)
    g.add_box(TOWER, -0.68, 0.68, shaft_base_y, -1.60, 7.30, 7.72, "Tower_MullionNavy")
    g.add_box(TOWER, -0.68, 0.68, shaft_base_y, -1.60, -7.72, -7.30, "Tower_MullionNavy")
    # East & West vertical piers + central reveal
    for pz, pd in ((-7.95, 0.68), (-3.10, 0.48), (2.62, 0.48), (7.27, 0.68)):
        g.add_box(TOWER, 11.52, 12.10, shaft_base_y, -1.60, pz, pz + pd, "Tower_Precast")
        g.add_box(TOWER, -12.10, -11.52, shaft_base_y, -1.60, pz, pz + pd, "Tower_Precast")
    g.add_box(TOWER, 11.32, 11.74, shaft_base_y, -1.60, -0.58, 0.58, "Tower_MullionNavy")
    g.add_box(TOWER, -11.74, -11.32, shaft_base_y, -1.60, -0.58, 0.58, "Tower_MullionNavy")

    # Slender Champaña vertical accent fins framing the outer projecting bays
    for mx in (-9.2, -3.6, 3.6, 9.2):
        g.add_box(TOWER, mx - 0.05, mx + 0.05, shaft_base_y, -1.60, 7.68, 7.82, "Roof_TrimChampagne")
        g.add_box(TOWER, mx - 0.05, mx + 0.05, shaft_base_y, -1.60, -7.82, -7.68, "Roof_TrimChampagne")

    # 22 crisp residential tiers below the penthouse with TRUE recessed lit rooms, timber soffits & glass balconies
    tier_count = 22
    tier_h = (abs(shaft_base_y) - 1.60) / tier_count
    bay_rng = np.random.default_rng(2026)

    for tier in range(tier_count):
        ty = -1.60 - (tier + 1) * tier_h
        slab_top = ty + 0.30
        ceil_y = ty + tier_h - 0.24

        # Main floor plate slab + recessed interior soffit
        g.add_box(TOWER, -12.25, 12.25, ty, slab_top, -8.25, 8.25, "Tower_Precast")
        g.add_box(TOWER, -11.75, 11.75, ty - 0.10, ty, -7.78, 7.78, "Tower_MullionNavy")

        # Recessed interior room divider walls perpendicular to glass (creates authentic depth while orbiting!)
        for rx in (-6.0, 0.0, 6.0):
            g.add_box(TOWER, rx - 0.14, rx + 0.14, slab_top, ceil_y, 4.8, 7.45, "Tower_InteriorWall")
            g.add_box(TOWER, rx - 0.14, rx + 0.14, slab_top, ceil_y, -7.45, -4.8, "Tower_InteriorWall")
        for rz in (-3.0, 3.0):
            g.add_box(TOWER, 8.4, 11.45, slab_top, ceil_y, rz - 0.14, rz + 0.14, "Tower_InteriorWall")
            g.add_box(TOWER, -11.45, -8.4, slab_top, ceil_y, rz - 0.14, rz + 0.14, "Tower_InteriorWall")

        # Varied warm illuminated apartment interiors set BACK behind the glass (real parallax + gentle bloom!)
        lit_pattern = (tier * 7 + 3) % 5
        # South facade bays (+Z)
        for bx0, bx1, seed_off in ((-11.1, -6.4, 0), (-5.6, -1.2, 1), (1.2, 5.6, 2), (6.4, 11.1, 3)):
            roll = (tier * 13 + seed_off * 5) % 7
            if roll in (0, 2, 4) or (tier < 3 and seed_off in (1, 2)):
                glow_mat = "Tower_WarmBayGlow" if (roll == 0 or tier < 2) else "Tower_SoftBayGlow"
                # Warm illuminated ceiling cove + back wall wash inside the recessed room
                g.add_box(TOWER, bx0 + 0.25, bx1 - 0.25, ceil_y - 0.16, ceil_y, 5.15, 7.15, glow_mat)
                g.add_box(TOWER, bx0 + 0.35, bx1 - 0.35, slab_top + 0.25, ceil_y - 0.25, 4.82, 5.05, glow_mat)
                # Subtle interior silhouette table/sofa block for believable depth
                mid_x = 0.5 * (bx0 + bx1)
                g.add_box(TOWER, mid_x - 1.0, mid_x + 1.0, slab_top, slab_top + 0.72, 5.85, 6.65, "Tower_InteriorDim")
        # North facade bays (-Z)
        for bx0, bx1, seed_off in ((-11.1, -6.4, 1), (-5.6, -1.2, 3), (1.2, 5.6, 0), (6.4, 11.1, 2)):
            roll = (tier * 11 + seed_off * 7) % 6
            if roll in (0, 3):
                glow_mat = "Tower_WarmBayGlow" if roll == 0 else "Tower_SoftBayGlow"
                g.add_box(TOWER, bx0 + 0.25, bx1 - 0.25, ceil_y - 0.16, ceil_y, -7.15, -5.15, glow_mat)
                g.add_box(TOWER, bx0 + 0.35, bx1 - 0.35, slab_top + 0.25, ceil_y - 0.25, -5.05, -4.82, glow_mat)
        # East & West side bays (+X / -X)
        if lit_pattern in (0, 2, 4):
            g.add_box(TOWER, 8.75, 11.15, ceil_y - 0.16, ceil_y, -2.6, 2.6, "Tower_WarmBayGlow" if lit_pattern == 0 else "Tower_SoftBayGlow")
            g.add_box(TOWER, 8.42, 8.65, slab_top + 0.25, ceil_y - 0.25, -2.4, 2.4, "Tower_SoftBayGlow")
        if lit_pattern in (1, 3):
            g.add_box(TOWER, -11.15, -8.75, ceil_y - 0.16, ceil_y, -2.6, 2.6, "Tower_SoftBayGlow")

        # Sculpted cantilevered corner/front terraces with warm timber soffits & glass balustrades
        if tier % 2 == 0:
            # South-East & South-West projecting terraces
            g.add_box(TOWER, -12.6, -1.35, ty, slab_top + 0.04, 7.65, 9.35, "Tower_PrecastShade")
            g.add_box(TOWER, -12.5, -1.45, ty - 0.05, ty, 7.70, 9.25, "Tower_SoffitWood")
            g.add_box(GLASS, -12.55, -1.40, slab_top + 0.04, slab_top + 1.08, 9.28, 9.33, "Glass_Railing")

            g.add_box(TOWER, 1.35, 13.05, ty, slab_top + 0.04, 7.65, 9.35, "Tower_PrecastShade")
            g.add_box(TOWER, 1.45, 12.95, ty - 0.05, ty, 7.70, 9.25, "Tower_SoffitWood")
            g.add_box(GLASS, 1.40, 13.00, slab_top + 0.04, slab_top + 1.08, 9.28, 9.33, "Glass_Railing")
            g.add_box(TOWER, -12.6, 13.05, slab_top + 0.02, slab_top + 0.08, 9.27, 9.36, "Roof_TrimChampagne")
        else:
            # North & East cantilevered terraces for full 360° visual richness
            g.add_box(TOWER, -12.6, 12.6, ty, slab_top + 0.04, -9.25, -7.65, "Tower_PrecastShade")
            g.add_box(TOWER, -12.5, 12.5, ty - 0.05, ty, -9.18, -7.70, "Tower_SoffitWood")
            g.add_box(GLASS, -12.55, 12.55, slab_top + 0.04, slab_top + 1.08, -9.23, -9.18, "Glass_Railing")

            g.add_box(TOWER, 11.65, 13.15, ty, slab_top + 0.04, -4.8, 7.65, "Tower_PrecastShade")
            g.add_box(GLASS, 13.08, 13.13, slab_top + 0.04, slab_top + 1.08, -4.75, 7.60, "Glass_Railing")

        # Sky-garden planters on every 5th terrace for Arboleda botanical character
        if tier in (3, 8, 13, 18):
            for sx in (-10.8, 10.8):
                g.add_box(TOWER, sx - 1.2, sx + 1.2, slab_top + 0.04, slab_top + 0.56, 8.35, 9.15, "Travertine_Light")
                g.add_ellipsoid(TOWER, sx, slab_top + 0.95, 8.75, 0.95, 0.58, 0.45, "Foliage_Lush", 8, 6)

    # 4-Tier Stepped Landscaped Podium (levels 1–4, glowing arrival lobby, rooftop garden setbacks)
    podium_tiers = [
        (-15.5, 15.5, -11.5, 11.5, -70.6, shaft_base_y),
        (-19.5, 19.5, -14.2, 14.2, -73.2, -70.6),
        (-24.0, 24.0, -16.8, 16.8, -75.8, -73.2),
        (-28.5, 28.5, -19.2, 19.2, podium_base_y, -75.8),
    ]
    for idx_p, (px0, px1, pz0, pz1, py0, py1) in enumerate(podium_tiers):
        # Recessed glowing lobby/amenity glazing band + limestone cornice slab
        g.add_box(TOWER, px0 + 0.9, px1 - 0.9, py0 + 0.15, py1 - 0.36, pz0 + 0.9, pz1 - 0.9, "Tower_InteriorCore")
        g.add_box(TOWER, px0 + 1.3, px1 - 1.3, py0 + 0.35, py1 - 0.55, pz0 + 0.82, pz1 - 0.82, "Tower_LobbyGlow" if idx_p >= 2 else "Tower_SoftBayGlow")
        g.add_box(GLASS, px0 + 0.5, px1 - 0.5, py0 + 0.15, py1 - 0.36, pz1 - 0.56, pz1 - 0.50, "Tower_ReflectiveGlass")
        g.add_box(GLASS, px0 + 0.5, px1 - 0.5, py0 + 0.15, py1 - 0.36, pz0 + 0.50, pz0 + 0.56, "Tower_ReflectiveGlass")
        g.add_box(TOWER, px0, px1, py1 - 0.38, py1, pz0, pz1, "Tower_Precast")
        g.add_box(TOWER, px0 - 0.06, px1 + 0.06, py1 - 0.44, py1 - 0.37, pz0 - 0.06, pz1 + 0.06, "Roof_TrimChampagne")
        # Planted greenery border on each podium setback roof
        g.add_box(TOWER, px0 + 0.5, px1 - 0.5, py1, py1 + 0.32, pz1 - 1.4, pz1 - 0.3, "Foliage_CanopyDark")
        g.add_box(TOWER, px0 + 0.5, px1 - 0.5, py1, py1 + 0.32, pz0 + 0.3, pz0 + 1.4, "Foliage_CanopyDark")

    # Signature Arrival Porte-Cochère Canopy & Motor Court (+Z front elevation)
    g.add_box(TOWER, -8.8, 8.8, -74.6, -74.1, 18.8, 25.6, "Tower_Precast")
    g.add_box(TOWER, -8.5, 8.5, -74.7, -74.55, 19.1, 25.3, "Tower_LobbyGlow")
    for cx in (-7.8, 7.8):
        g.add_box(TOWER, cx - 0.36, cx + 0.36, podium_base_y, -74.6, 24.4, 25.1, "Tower_Precast")
    # Circular landscaped arrival motor court & central water feature
    g.add_cylinder(TOWER, 0.0, 29.5, ground_y, ground_y + 0.14, 11.5, "Arboleda_RoadAsphalt", segments=28)
    g.add_cylinder(TOWER, 0.0, 29.5, ground_y + 0.14, ground_y + 0.48, 4.4, "Arboleda_PlazaStone", segments=24)
    g.add_cylinder(TOWER, 0.0, 29.5, ground_y + 0.46, ground_y + 0.54, 3.6, "Water_Pool", segments=24)
    g.add_box(TOWER, -46.0, 46.0, ground_y + 0.02, ground_y + 0.14, 34.5, 42.5, "Arboleda_RoadAsphalt")

    # Arboleda Pool Terrace & Clubhouse Deck (-Z rear park elevation — rewarding 180° orbit!)
    g.add_box(TOWER, -24.5, 24.5, podium_base_y, -77.35, -34.5, -18.8, "Arboleda_PlazaStone")
    g.add_box(TOWER, -17.5, 17.5, -77.42, -77.26, -31.8, -21.2, "Water_Pool")
    g.add_box(TOWER, -17.8, 17.8, -77.36, -77.22, -32.1, -31.7, "Travertine_Light")
    g.add_box(TOWER, -17.8, 17.8, -77.36, -77.22, -21.3, -20.9, "Travertine_Light")
    # Poolside lounge chaises & glowing terrace bollards
    for chx in (-11.0, -7.2, -3.4, 3.4, 7.2, 11.0):
        g.add_box(TOWER, chx - 0.65, chx + 0.65, -77.35, -76.95, -20.4, -19.2, "Fabric_Linen")
    for bx in (-22.0, -11.0, 0.0, 11.0, 22.0):
        g.add_box(TOWER, bx - 0.18, bx + 0.18, -77.35, -76.55, -33.6, -33.2, "Tower_WarmBayGlow")
        g.add_box(TOWER, bx - 0.18, bx + 0.18, ground_y + 0.14, ground_y + 0.95, 33.8, 34.2, "Tower_WarmBayGlow")

    # Broad San Pedro Valley & Arboleda Park Ground Plane (continuous lush landscape — zero floating edge!)
    g.add_box(TOWER, -34.0, 34.0, ground_y + 0.04, podium_base_y, -35.0, 34.5, "Arboleda_PlazaStone")
    g.add_box(TOWER, -95.0, 95.0, ground_y - 0.35, ground_y + 0.04, -85.0, 85.0, "Arboleda_ParkGround")
    g.add_box(TOWER, -240.0, 240.0, ground_y - 0.95, ground_y - 0.35, -240.0, 240.0, "Arboleda_ValleyGround")

    # Multi-layered Organic Arboleda Park Trees (3-cluster sculpted canopies around podium, park & pool)
    park_rng = np.random.default_rng(707)
    park_trees = [
        # Front court & promenade flankers
        (-32.0, 22.0), (-25.0, 28.0), (-17.5, 31.5), (17.5, 31.5), (25.5, 28.0), (33.0, 21.5),
        (-36.0, 12.0), (-35.0, 1.0), (-36.5, -10.5), (-34.0, -22.0), (-29.5, -32.0),
        (36.0, 12.0), (35.5, 0.5), (36.5, -11.0), (34.5, -22.5), (29.5, -32.5),
        # Rear Arboleda central park grove behind pool terrace
        (-22.0, -40.0), (-11.0, -42.5), (0.0, -44.0), (11.5, -42.0), (22.5, -39.5),
        (-42.0, -36.0), (-48.0, -18.0), (-46.0, 8.0), (-44.0, 28.0),
        (42.0, -36.0), (48.0, -18.0), (46.0, 8.0), (44.0, 28.0),
        # Outer Valle del Campestre tree belt
        (-62.0, -24.0), (-58.0, 16.0), (-30.0, -56.0), (0.0, -58.0), (32.0, -54.0),
        (60.0, -22.0), (58.0, 18.0), (-20.0, 48.0), (22.0, 49.0),
    ]
    for tx, tz in park_trees:
        base_r = float(park_rng.uniform(2.6, 4.1))
        trunk_h = float(park_rng.uniform(2.4, 4.0))
        g.add_cylinder(TOWER, tx, tz, ground_y, ground_y + trunk_h, 0.34, "Wood_SmokedOak", segments=7)
        # 3 overlapping foliage clusters per tree for natural silhouette
        g.add_ellipsoid(TOWER, tx, ground_y + trunk_h + base_r * 0.55, tz, base_r * 1.05, base_r * 0.78, base_r * 0.98, "Foliage_CanopyDark", 7, 5)
        g.add_ellipsoid(TOWER, tx + base_r * 0.38, ground_y + trunk_h + base_r * 0.78, tz - base_r * 0.22, base_r * 0.72, base_r * 0.58, base_r * 0.68, "Foliage_Lush", 6, 4)
        g.add_ellipsoid(TOWER, tx - base_r * 0.34, ground_y + trunk_h + base_r * 0.92, tz + base_r * 0.25, base_r * 0.60, base_r * 0.48, base_r * 0.58, "Foliage_Highlight", 6, 4)

    # 12. Layered San Pedro Skyline, Sierra Madre & Cerro de la Silla Horizon Context
    # Inner Sierra Madre foothills (South/West sweep)
    sierra_near = []
    for deg in range(-30, 210, 10):
        rad = math.radians(deg)
        dist = 165.0 + 12.0 * math.sin(rad * 3.0)
        ridge_h = (
            -18.0
            + 26.0 * math.pow(max(0.0, math.sin(rad)), 1.25)
            + 12.0 * math.sin(rad * 4.5 + 0.6) ** 2
            + 6.5 * math.cos(rad * 7.0)
        )
        sierra_near.append((math.cos(rad) * dist, math.sin(rad) * dist, ridge_h))
    g.add_mountain_ridge(CTX, sierra_near, base_y=ground_y - 2.0, thickness=28.0, mat="Horizon_SierraNear")

    # Distant atmospheric Sierra Madre + iconic Cerro de la Silla twin peaks
    silla_pts = [
        (165.0, -78.0, -42.0),
        (178.0, -40.0, -6.0),
        (188.0, -10.0, 26.0),
        (192.0, 12.0, 14.0),
        (190.0, 34.0, 34.0),
        (182.0, 62.0, 6.0),
        (168.0, 95.0, -42.0),
    ]
    g.add_mountain_ridge(CTX, silla_pts, base_y=ground_y - 2.0, thickness=32.0, mat="Horizon_SierraFar")

    # Northern Monterrey / Valle Oriente distant mountain ridge so 360° orbit has zero empty horizon
    north_ridge = []
    for deg in range(195, 355, 12):
        rad = math.radians(deg)
        dist = 185.0 + 14.0 * math.cos(rad * 2.5)
        ridge_h = -34.0 + 18.0 * abs(math.sin(rad * 2.2)) + 8.0 * math.cos(rad * 5.0) ** 2
        north_ridge.append((math.cos(rad) * dist, math.sin(rad) * dist, ridge_h))
    g.add_mountain_ridge(CTX, north_ridge, base_y=ground_y - 2.0, thickness=30.0, mat="Horizon_SierraFar")

    # Rich San Pedro / Valle Oriente / Arboleda neighbor skyline silhouettes (24 varied towers)
    skyline_towers = [
        # Arboleda & Campestre mid-ground neighbors (lower than Torre Árbol crown so hero dominates!)
        (56.0, 44.0, 9.5, 8.2, ground_y, -26.0, "Horizon_Helicon"),
        (76.0, 24.0, 9.0, 8.6, ground_y, -32.0, "Horizon_CityTower"),
        (70.0, -28.0, 10.5, 8.0, ground_y, -35.0, "Horizon_CityTower"),
        (-58.0, 38.0, 9.4, 8.4, ground_y, -30.0, "Horizon_CityTower"),
        (-66.0, -18.0, 10.2, 8.0, ground_y, -34.0, "Horizon_CityTower"),
        (-48.0, -54.0, 8.8, 7.8, ground_y, -38.0, "Horizon_CityTower"),
        (44.0, -58.0, 9.6, 8.2, ground_y, -36.0, "Horizon_CityTower"),
        # Distant Valle Oriente / Monterrey dramatic skyline ring (Torre KOI / Sofía / Metropolitans inspired)
        (112.0, -52.0, 12.0, 10.0, ground_y, -6.0, "Horizon_Helicon"),
        (124.0, -30.0, 10.5, 9.5, ground_y, -16.0, "Horizon_CityTower"),
        (118.0, -8.0, 11.2, 9.2, ground_y, -22.0, "Horizon_CityTower"),
        (106.0, 42.0, 11.5, 9.6, ground_y, -24.0, "Horizon_CityTower"),
        (86.0, 74.0, 10.0, 8.8, ground_y, -32.0, "Horizon_CityTower"),
        (36.0, 96.0, 11.0, 8.8, ground_y, -38.0, "Horizon_CityTower"),
        (-16.0, 98.0, 11.4, 9.0, ground_y, -34.0, "Horizon_CityTower"),
        (-68.0, 84.0, 10.2, 8.6, ground_y, -36.0, "Horizon_CityTower"),
        (-102.0, 48.0, 10.8, 9.2, ground_y, -28.0, "Horizon_CityTower"),
        (-114.0, 8.0, 11.5, 9.4, ground_y, -22.0, "Horizon_Helicon"),
        (-106.0, -44.0, 10.6, 8.8, ground_y, -28.0, "Horizon_CityTower"),
        (-76.0, -86.0, 11.0, 9.2, ground_y, -32.0, "Horizon_CityTower"),
        (-24.0, -96.0, 10.2, 8.8, ground_y, -36.0, "Horizon_CityTower"),
        (28.0, -94.0, 11.4, 9.0, ground_y, -30.0, "Horizon_CityTower"),
        (78.0, -82.0, 10.8, 9.2, ground_y, -24.0, "Horizon_CityTower"),
    ]
    for tx, tz, tw, td, ty0, ty1, tmat in skyline_towers:
        g.add_box(CTX, tx - tw * 0.5, tx + tw * 0.5, ty0, ty1, tz - td * 0.5, tz + td * 0.5, tmat)
        g.add_box(CTX, tx - tw * 0.46, tx + tw * 0.46, ty1, ty1 + 0.38, tz - td * 0.46, tz + td * 0.46, "Horizon_CityGlow")

    verts, tris, byte_len = g.export_glb(OUT_GLB)
    print(
        f"Exported {OUT_GLB} | {verts:,} verts, {tris:,} tris | "
        f"{byte_len / 1024:.1f} KB ({byte_len / (1024 * 1024):.3f} MB)"
    )


if __name__ == "__main__":
    build_penthouse()
