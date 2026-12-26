src=open('Spa/Genplan/scene.py').read()
exec(src[:src.index('for name in [')])
for o in list(S.objects):
 if not o.name.startswith(('real_terrain','stage_2','slopes_stage1','skicenter__','spa__Deck')):b.data.objects.remove(o,do_unlink=True)
 else:o.hide_viewport=o.hide_render=False;o.hide_set(False)
for c in b.data.collections:c.hide_viewport=c.hide_render=False
b.context.view_layer.update()
deck=next(o for o in S.objects if o.name.startswith('spa__Deck'))
print('DECK',[(deck.matrix_world@Vector(v))[:] for v in deck.bound_box],flush=True)
b.data.objects.remove(deck,do_unlink=True)
exec(src[src.index('terrain=next'):src.index('# Show a clear path')])
j=json.load(open('Spa/AR07/Views/geom.json'))
axes=np.array(j['axes']);origin=(np.array(j['origin'])+axes@[7.5,-35.5])*[1,-1]
print('ORIGIN',origin,h(origin),flush=True)
print([(o.name,list(o.location)) for o in S.objects if 'ski' in o.name.lower()][:3])
b.ops.wm.save_as_mainfile(filepath=os.path.abspath('base16.blend'),compress=True)
