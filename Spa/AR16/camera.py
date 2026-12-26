import bpy as b,os
s=b.context.scene;O=b.data.objects
s.render.engine='CYCLES';s.cycles.samples=2;s.cycles.use_denoising=False;s.cycles.max_bounces=1
s.render.image_settings.file_format='PNG';s.render.image_settings.color_mode='RGB'
s.world=b.data.worlds.new('W');s.world.color=(.64,.74,1)
s.view_settings.view_transform='Standard'
for o in s.objects:
 if o.type not in ['MESH','CURVE']:continue
 n=o.name
 col=0xe3e9f4
 if n[:2].isdigit() and n[2]==' ':col=[0,0xeeeae3,0x344351,0x998575,0x58abcf,0x15344a,0x35789b,0x8e674a,0x203448,0xb88b57,0x304353,0x1d3841,0xffffff,0x485460,0x314550][int(n[:2])]
 elif 'Trees' in n or 'grove' in n:col=0x284538
 elif 'hotel' in n or 'housing' in n or 'podium' in n:col=0x987653
 elif 'Thermal' in n:col=0x36b8cd
 elif 'Shore' in n:col=0x6a89ad
 elif 'Lounger' in n:col=0x865834
 elif 'Stage1_' in n:col=0x323845
 elif 'Court' in n:col=0xbcb9ba
 elif 'skicenter' in n:col=0xc5925b
 elif 'Projected' in n:o.hide_render=True
 if len(o.data.materials) and o.data.materials[0] and o.data.materials[0].name.startswith('style'):continue
 m=b.data.materials.new('style');m.diffuse_color=tuple(((col>>i&255)/255)**2.2 for i in [16,8,0])+(1,)
 o.data.materials.clear();o.data.materials.append(m)
l=s.view_layers[0];l.use_pass_object_index=True;l.use_pass_z=True
s.use_nodes=True;t=s.node_tree;t.nodes.clear();r=t.nodes.new('CompositorNodeRLayers')
t.links.new(r.outputs['Image'],t.nodes.new('CompositorNodeComposite').inputs[0])
for name in ['Front16','Corner16']:
 s.camera=O[name];s.render.filepath='/tmp/'+name+'.png'
 for p in list(t.nodes):
  if p.type=='OUTPUT_FILE':t.nodes.remove(p)
 for key in ['IndexOB','Depth']:
  f=t.nodes.new('CompositorNodeOutputFile');f.base_path='/tmp/';f.file_slots[0].path=name+key;f.format.file_format='OPEN_EXR';f.format.color_depth='32';t.links.new(r.outputs[key],f.inputs[0])
 b.ops.render.render(write_still=True)
