s=open('Spa/AR07/Views/quick.py').read().replace('[20,-50]','[7.5,-35.5]')
exec(s[:s.index("slab('Apron'")])
D='Spa/AR14/'
T=np.array([[3**.5/2,-.5],[.5,3**.5/2]])
def loc(p):return site([*(T@p[:2]),p[2]])
h=json.load(open(D+'site.json'))
def rel(p):return T@p[:2]
slab('court',[rel(np.array(p)) for p in [(-85,14),(-55,60),(-15,66),(54,31),(68,-36),(45,-64),(-26,-64),(-80,-30)]],.07,2,tint('stone',(.42,.41,.37),.25))
for i,q in enumerate(h['pools']):slab('Water'+str(i),[rel(p) for p in q[:-1]],.27,.25,water)
for q in h['loungers']:slab('Sunbed',[rel(p) for p in q],.55,.4,tint('chair',(.95,.92,.8),.35))
fir=tint('fir',(.035,.14,.08),.24)
for i,p in enumerate(h['trees']):cyl(loc([*p,0]),loc([*p,5+i%4]),2.35,fir,.001)
for name,vs,f in json.load(open(D+'winter.json')):
 j=int(name[:2]) if name[0].isdigit() else 14
 col=[None,(.9,.92,.94),(.1,.11,.13),(.7,.44,.25),(.08,.46,.85),(.11,.21,.32),(.67,.88,.98),(.68,.32,.12),(.06,.05,.045),(.78,.46,.18),(.3,.3,.3),(.06,.06,.06),(.98,.99,1),(1,1,1),(1,.7,.2)][j]
 me=b.data.meshes.new(name);me.from_pydata([loc(p) for p in vs],[],f);me.materials.append(tint(name,col,.76));o=b.data.objects.new(name,me);S.collection.objects.link(o)
exec(s[s.index("cam=b.data"):s.index("for i,(eye")])
D='Spa/AR14/'
for i,(eye,aim,lens) in enumerate([([-155,-146,26],[-3,1,6],59),([-118,-220,11],[-5,0,6],64)]):
 cam.location=loc(eye);cam.rotation_euler=(loc(aim)-cam.location).to_track_quat('-Z','Y').to_euler();cam.data.lens=lens;cam.data.clip_end=4000
 S.render.resolution_x=1280;S.render.resolution_y=720;S.render.resolution_percentage=100;S.cycles.samples=2;S.cycles.max_bounces=1;S.render.engine='CYCLES';S.use_nodes=False;S.render.filepath=os.path.abspath(D+'cam%d.png'%i)
 b.ops.render.render(write_still=True)
