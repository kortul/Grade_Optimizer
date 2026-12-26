import bpy as b
s=b.context.scene
s.render.engine='CYCLES';s.cycles.samples=3;s.cycles.use_denoising=False;s.render.resolution_percentage=100;s.render.resolution_x=1500;s.render.resolution_y=1000
s.world=b.data.worlds.new('W');s.world.color=(1,1,1)
s.view_settings.view_transform='Standard'
for o in b.data.objects:
 if o.type!='MESH':continue
 if not o.name[:2].isdigit() or o.name.startswith('12'):o.hide_render=True;continue
 mat=b.data.materials.new('style');o.data.materials.clear();o.data.materials.append(mat)
 color=[0,0xe3e6e5,0x344351,0x998575,0x58abcf,0x15344a,0x35789b,0x466070,0x203448,0xb88b57,0x304353,0x1d3841][int(o.name[:2])]
 mat.diffuse_color=tuple(((color>>i&255)/255)**2.2 for i in [16,8,0])+(1,)
o=b.data.objects['04 Twin peaks']
for p in o.data.polygons:p.use_smooth=False
for c in b.data.objects:
 if c.name.startswith('15 '):
  s.camera=c;s.render.filepath='/tmp/'+b.path.basename(b.data.filepath)[8]+c.name[3:]+'.png';b.ops.render.render(write_still=True)
