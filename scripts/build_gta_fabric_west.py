"""Blender 5 background build, Meshopt round-trip and Cycles proof for zones 8–15.

Use the same atlas, placement index and audit on both sides of the shard seams.
Run with blender --background --python scripts/build_gta_fabric_west.py
"""
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parent))
from build_gta_fabric_east_central import run


if __name__ == '__main__':
    run(('midwest', 'farwest'))
