#!/usr/bin/env python3
"""
Stitch generated interior walkthrough clips (from Google Flow Veo 3.1, Kling 4.5,
or Higgsfield HappyWan) into a single seamless, web-streaming 1080p MP4 for the
Caty Erhard 3D Property Map.

Usage:
  1. Place clips named 01_*.mp4, 02_*.mp4, ... inside:
       scripts/walkthrough_clips/<listing-id>/
  2. Run:
       python3 scripts/stitch_walkthrough.py torre-arbol-penthouse
  3. Output writes to:
       public/assets/walkthroughs/<listing-id>.mp4
"""
import glob
import json
import os
import subprocess
import sys


def get_duration(path: str) -> float:
    out = subprocess.check_output(
        [
            "ffprobe",
            "-v",
            "error",
            "-show_entries",
            "format=duration",
            "-of",
            "default=noprint_wrappers=1:nokey=1",
            path,
        ],
        text=True,
    ).strip()
    return float(out)


def main() -> None:
    if len(sys.argv) < 2:
        print("Usage: python3 scripts/stitch_walkthrough.py <listing-id>")
        sys.exit(1)

    listing_id = sys.argv[1]
    root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    clips_dir = os.path.join(root, "scripts", "walkthrough_clips", listing_id)
    out_dir = os.path.join(root, "public", "assets", "walkthroughs")
    os.makedirs(out_dir, exist_ok=True)
    out_path = os.path.join(out_dir, f"{listing_id}.mp4")

    clips = sorted(glob.glob(os.path.join(clips_dir, "*.mp4")))
    if not clips:
        print(f"No .mp4 clips found in {clips_dir}")
        sys.exit(1)

    print(f"Found {len(clips)} clips for {listing_id}: {[os.path.basename(c) for c in clips]}")
    fade_s = 0.6

    if len(clips) == 1:
        cmd = [
            "ffmpeg",
            "-y",
            "-i",
            clips[0],
            "-vf",
            "scale=1920:1080:force_original_aspect_ratio=increase,crop=1920:1080,fps=30,format=yuv420p",
            "-an",
            "-c:v",
            "libx264",
            "-pix_fmt",
            "yuv420p",
            "-profile:v",
            "high",
            "-level",
            "4.1",
            "-crf",
            "23",
            "-preset",
            "fast",
            "-movflags",
            "+faststart",
            out_path,
        ]
        subprocess.run(cmd, check=True)
    else:
        inputs = []
        filters = []
        durations = [get_duration(c) for c in clips]
        for i, c in enumerate(clips):
            inputs.extend(["-i", c])
            filters.append(
                f"[{i}:v]scale=1920:1080:force_original_aspect_ratio=increase,"
                f"crop=1920:1080,fps=30,settb=AVTB,format=yuv420p[v{i}]"
            )

        prev = "v0"
        elapsed = durations[0]
        for i in range(1, len(clips)):
            offset = max(0.2, elapsed - fade_s)
            nxt = f"xf{i}" if i < len(clips) - 1 else "vout"
            filters.append(
                f"[{prev}][v{i}]xfade=transition=fade:duration={fade_s}:offset={offset:.3f}[{nxt}]"
            )
            prev = nxt
            elapsed = offset + durations[i]

        cmd = [
            "ffmpeg",
            "-y",
            *inputs,
            "-filter_complex",
            ";".join(filters),
            "-map",
            "[vout]",
            "-an",
            "-c:v",
            "libx264",
            "-pix_fmt",
            "yuv420p",
            "-profile:v",
            "high",
            "-level",
            "4.1",
            "-crf",
            "23",
            "-preset",
            "fast",
            "-movflags",
            "+faststart",
            out_path,
        ]
        subprocess.run(cmd, check=True)

    size_mb = os.path.getsize(out_path) / (1024 * 1024)
    print(f"Wrote seamless 1080p walkthrough: {out_path} ({size_mb:.2f} MB)")


if __name__ == "__main__":
    main()
