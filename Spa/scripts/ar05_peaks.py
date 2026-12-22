"""Run in Blender on the registered AR05 winter scene. Only tests panel elevations."""
import bpy
from bpy_extras.object_utils import world_to_camera_view

s = bpy.context.scene
def points(name):
    obj = s.objects[name]
    if obj.hide_render:
        raise ValueError(name)
    return [obj.matrix_world @ v.co for v in obj.data.vertices]

datum = 21.92835
roof = max(v.z for v in points("Deck"))
panels = points("Cushions")
if abs(roof - datum - 10.530) > .001:
    raise ValueError("Roof elevation")
first = max(panels, key=lambda v: v.z)
# Separate the two peak regions by horizontal distance in metres.
second = max((v for v in panels if (v.xy-first.xy).length > 30), key=lambda v: v.z)
for peak, expected in zip((first, second), (15.147, 14.155)):
    print("Z, rise (m)", round(peak.z-datum,4), round(peak.z-roof,4))
    if abs(peak.z-datum-expected) > .001:
        raise ValueError("Panel elevation")
    for cam in ("CAM-03","CAM-05"):
        x,y,d = world_to_camera_view(s,s.objects[cam],peak)
        print(cam,"normalized from top left",round(x,5),round(1-y,5),"depth",round(d,2))
