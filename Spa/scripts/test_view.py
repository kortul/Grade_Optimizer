import bpy
import sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).parent))
from check_view import snapshot, compare
ref = snapshot()
compare(ref)
scene = bpy.context.scene
mesh = next(o for o in scene.objects if o.type == "MESH" and len(o.data.vertices))
for obj, key in [(scene.camera.data, "lens"), (mesh.data.vertices[0].co, "z")]:
    old = getattr(obj, key)
    setattr(obj, key, old + 1)
    mesh.data.update()
    try:
        compare(ref)
    except ValueError as exc:
        print("Blocked", exc)
    else:
        raise RuntimeError("Missed " + key)
    setattr(obj, key, old)
    mesh.data.update()
print("PASS regression")
