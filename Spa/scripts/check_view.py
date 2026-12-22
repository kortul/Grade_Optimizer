"""Blender headless preflight. Compare against a separately reviewed reference."""
import bpy
import hashlib
import json
import sys
import array
from pathlib import Path


def snapshot():
    scene = bpy.context.scene
    bpy.context.view_layer.update()
    graph = bpy.context.evaluated_depsgraph_get()
    cam = scene.camera.evaluated_get(graph)
    render = scene.render
    if render.use_border or render.use_compositing and scene.use_nodes:
        raise ValueError("Disable crop and compositor for the reference render")
    result = {"camera": [cam.name, list(map(list, cam.matrix_world)),
                         cam.data.type, cam.data.lens, cam.data.sensor_width,
                         cam.data.sensor_height, cam.data.sensor_fit,
                         cam.data.shift_x, cam.data.shift_y, cam.data.ortho_scale,
                         cam.data.clip_start, cam.data.clip_end],
              "frame": [scene.frame_current, render.resolution_x, render.resolution_y,
                        render.resolution_percentage, render.pixel_aspect_x,
                        render.pixel_aspect_y]}
    cache = {}
    for obj in scene.objects:
        if obj.type not in {'MESH', 'CURVE', 'SURFACE', 'FONT'}:
            continue
        ev = obj.evaluated_get(graph)
        if ev.data not in cache:
            mesh = ev.to_mesh()
            try:
                digest = hashlib.sha256()
                for seq, key, kind, n in [(mesh.vertices, 'co', 'f', 3),
                                          (mesh.loops, 'vertex_index', 'i', 1),
                                          (mesh.polygons, 'loop_total', 'i', 1)]:
                    a = array.array(kind, [0]) * (len(seq)*n)
                    seq.foreach_get(key, a)
                    digest.update(a.tobytes())
                cache[ev.data] = digest.hexdigest()
            finally:
                ev.to_mesh_clear()
        result["object/" + obj.name] = [cache[ev.data], list(map(list, ev.matrix_world)),
                                       obj.hide_render, obj.visible_camera]
    for c in bpy.data.collections:
        result["collection/" + c.name] = [c.hide_render, sorted(o.name for o in c.objects)]
    return result


def compare(reference):
    current = snapshot()
    changes = sorted(k for k in set(reference) | set(current)
                     if reference.get(k) != current.get(k))
    if changes:
        raise ValueError("View changed: " + ", ".join(changes[:20]))


if __name__ == "__main__":
    action, path = sys.argv[sys.argv.index("--")+1:]
    if action == "record":
        with Path(path).open("x", encoding="utf8") as f:
            json.dump(snapshot(), f, sort_keys=True)
    elif action in ("check", "render"):
        compare(json.loads(Path(path).read_text(encoding="utf8")))
        print("PASS geometry and camera")
        if action == "render":
            bpy.ops.render.render(write_still=True)
    else:
        raise ValueError("Expected record, check or render")
