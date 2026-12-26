import bpy as b
from mathutils import Vector
s=b.context.scene;O=b.data.objects;k=b.path.basename(b.data.filepath)[8]
s.render.engine='CYCLES';s.cycles.samples=4;s.cycles.use_denoising=False;s.render.resolution_percentage=100
s.world=b.data.worlds.new('W');s.world.color=(.63,.69,.78)
s.view_settings.view_transform='Standard';s.render.film_transparent=True
def material(color):
 mat=b.data.materials.new('style');mat.diffuse_color=tuple(((color>>i&255)/255)**2.2 for i in [16,8,0])+(1,);return mat
for o in O:
 if o.type!='MESH':continue
 if not o.name[:2].isdigit():o.hide_render=True;continue
 color=[0,0xeeeae3,0x344351,0x998575,0x58abcf,0x15344a,0x35789b,0x466070,0x203448,0xb88b57,0x304353,0x1d3841,0xffffff][int(o.name[:2])]
 o.data.materials[0]=material(color)
 if o.name.startswith('01'):o.data.materials[1]=material(0x293340)
sun=b.data.lights.new('day','SUN');sun.energy=1.35;sun.angle=.12
ob=O.new('day',sun);s.collection.objects.link(ob);ob.rotation_euler=Vector((.45,.32,-1)).to_track_quat('-Z','Y').to_euler()
cam=O.new('Detail',b.data.cameras.new('Detail'));s.collection.objects.link(cam);cam.location=(-32,-40,6.6);cam.data.lens=64
cam.rotation_euler=(Vector((-18,-21,8.7))-cam.location).to_track_quat('-Z','Y').to_euler()
s.render.resolution_x=1440;s.render.resolution_y=960
s.render.use_border=True;s.render.use_crop_to_border=True
for c,name,lo,hi in [(O['15 Front'],'Front',.36,.63),(O['15 Corner'],'Corner',.30,.69),(cam,'Detail',.27,.73)]:
 s.camera=c;s.render.border_min_y=lo;s.render.border_max_y=hi
 for winter in (0,1):
  O['12 Snow study'].hide_render=not winter;O['12 Snow study'].hide_viewport=not winter
  s.render.filepath='/tmp/'+k+name+str(winter)+'.png';b.ops.render.render(write_still=True)
