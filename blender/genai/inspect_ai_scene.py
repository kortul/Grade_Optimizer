"""Headless AI inspection utilities for a built Grade Optimizer Blender scene.

Examples:
  blender --background blender/genai/scene/GradeOptimizer_AI_Scene.blend --python blender/genai/inspect_ai_scene.py -- --inventory
  blender --background blender/genai/scene/GradeOptimizer_AI_Scene.blend --python blender/genai/inspect_ai_scene.py -- --sample-go-xz 420 -980
  blender --background blender/genai/scene/GradeOptimizer_AI_Scene.blend --python blender/genai/inspect_ai_scene.py -- --sample-go-xz 420 -980 --object-contains stage_2
"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

import bpy

SCRIPT_PATH = Path(__file__).resolve()
sys.path.insert(0, str(SCRIPT_PATH.parent))

from ai_scene_api import sample_surface_at_xy, sample_surface_at_go_xz, write_scene_inventory


def parse_args():
    values = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    parser = argparse.ArgumentParser(description="Inspect real Grade Optimizer scene dimensions and terrain.")
    parser.add_argument("--inventory", action="store_true", help="Write world-space object dimensions and asset bounds.")
    parser.add_argument("--output", type=Path, default=None, help="Optional JSON output path.")
    parser.add_argument("--sample-xy", nargs=2, type=float, metavar=("X_M", "Y_M"),
                        help="Sample in Blender world XY metres.")
    parser.add_argument("--sample-go-xz", nargs=2, type=float, metavar=("X_M", "Z_M"),
                        help="Sample directly in Grade Optimizer source X/Z metres.")
    parser.add_argument("--collection", default=None, help="Limit terrain sampling to one exact collection.")
    parser.add_argument("--object-contains", default=None, help="Limit terrain sampling to matching object names.")
    parser.add_argument("--print-inventory", action="store_true", help="Print compact inventory JSON to stdout.")
    return parser.parse_args(values)


def main():
    options = parse_args()
    default_output = SCRIPT_PATH.parent / "scene" / "scene_inventory.json"
    if options.inventory or options.print_inventory:
        output = options.output or default_output
        data = write_scene_inventory(output)
        print("[GradeOptimizer AI] Inventory written: {}".format(output))
        if options.print_inventory:
            print(json.dumps(data, ensure_ascii=False, indent=2))
    if options.sample_xy or options.sample_go_xz:
        if options.sample_go_xz:
            result = sample_surface_at_go_xz(
                options.sample_go_xz[0],
                options.sample_go_xz[1],
                collection_name=options.collection,
                object_name_contains=options.object_contains,
            )
        else:
            result = sample_surface_at_xy(
                options.sample_xy[0],
                options.sample_xy[1],
                collection_name=options.collection,
                object_name_contains=options.object_contains,
            )
        output = json.dumps(result, ensure_ascii=False, indent=2)
        print("[GradeOptimizer AI] Terrain sample:")
        print(output)
        if options.output:
            options.output.parent.mkdir(parents=True, exist_ok=True)
            options.output.write_text(output + "\n", encoding="utf-8")
    if not options.inventory and not options.print_inventory and not options.sample_xy and not options.sample_go_xz:
        raise SystemExit("Choose --inventory, --print-inventory, --sample-xy X Y or --sample-go-xz X Z.")


if __name__ == "__main__":
    main()
