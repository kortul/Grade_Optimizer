"""Store large static terrain meshes in a relative Blender library."""
import bpy as b, os
S=b.context.scene
objects=[o for o in S.objects if o.type=='MESH' and o.name.startswith(('real_terrain','stage_2','slopes_'))]
lib=b.path.abspath('//GP26-Terrain.blend')
names={o:o.data.name for o in objects}
b.data.libraries.write(lib,set(o.data for o in objects),compress=True)
with b.data.libraries.load(lib,link=True,relative=True) as (src,dst):
 dst.meshes=list(names.values())
for o,m in zip(objects,dst.meshes,strict=True):
 assert m and len(m.vertices)==len(o.data.vertices)
 old=o.data;o.data=m
 if not old.users:b.data.meshes.remove(old)
b.ops.wm.save_as_mainfile(filepath=b.data.filepath,compress=True)
