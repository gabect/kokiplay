import numpy as np, math, random, trimesh, os, json
from PIL import Image, ImageDraw, ImageFilter
from trimesh.visual.material import PBRMaterial
from trimesh.visual.texture import TextureVisuals
from pathlib import Path
OUT=Path(__file__).parent
rng=np.random.default_rng(7143); pr=random.Random(7143)
def unit(v):
 v=np.asarray(v,float); return v/max(np.linalg.norm(v),1e-9)
def basis(d):
 d=unit(d); a=unit(np.cross(d,[0,1,0] if abs(d[1])<.92 else [1,0,0])); return a,np.cross(d,a)
def mix(a,b,t): return np.array(a)*(1-t)+np.array(b)*t
# Original tile atlas. Four separate leaf/bloom compositions, supersampled.
S=512; atlas=Image.new('RGBA',(1024,1024));
for tile in range(4):
 im=Image.new('RGBA',(S*2,S*2)); d=ImageDraw.Draw(im); R=random.Random(90+tile)
 def leaf(x,y,l,w,a):
  dx,dy=math.cos(a),math.sin(a); px,py=-dy,dx
  pts=[(x,y)]+[(x+dx*l*t+px*w*math.sin(math.pi*t),y+dy*l*t+py*w*math.sin(math.pi*t)) for t in [.18,.38,.60,.80]]+[(x+dx*l,y+dy*l)]+[(x+dx*l*t-px*w*math.sin(math.pi*t),y+dy*l*t-py*w*math.sin(math.pi*t)) for t in [.8,.6,.38,.18]]
  c=R.choice([(73,108,39),(89,128,48),(109,143,56),(57,94,37),(119,151,64),(66,116,49)])
  d.polygon(pts,fill=(*c,255)); d.polygon([pts[0],*pts[1:6]],fill=tuple(min(255,k+12) for k in c)+(255,)); d.line([pts[0],pts[5]],fill=(145,165,79,220),width=2)
 def blossom(x,y,r,a):
  # Five fused lobes, subtle pale center and radial shading.
  hue=R.choice([(232,153,190),(246,183,209),(213,113,161),(242,163,201),(250,207,224),(229,137,180)])
  if R.random()<.23: # side view trumpet
   dx,dy=math.cos(a),math.sin(a); px,py=-dy,dx
   d.polygon([(x-dx*r*.85,y-dy*r*.85),(x+dx*r*.42+px*r*.62,y+dy*r*.42+py*r*.62),(x+dx*r*.65,y+dy*r*.65),(x+dx*r*.42-px*r*.62,y+dy*r*.42-py*r*.62)],fill=(*hue,255))
   x+=dx*r*.47; y+=dy*r*.47; r*=.72
  pts=[]
  for j in range(60):
   t=2*math.pi*j/60; rad=r*(.83+.17*math.cos(5*t)); pts.append((x+rad*math.cos(t+a),y+rad*math.sin(t+a)))
  d.polygon(pts,fill=(*hue,255))
  for k in range(5):
   t=a+k*2*math.pi/5; cx=x+math.cos(t)*r*.54; cy=y+math.sin(t)*r*.54; rr=r*.32
   d.ellipse((cx-rr,cy-rr,cx+rr,cy+rr),fill=tuple(min(255,q+13) for q in hue)+(255,))
  rr=r*.29; d.ellipse((x-rr,y-rr,x+rr,y+rr),fill=(250,218,218,255)); rr=r*.14; d.ellipse((x-rr,y-rr,x+rr,y+rr),fill=(226,174,101,255))
  for k in range(5):
   t=a+k*2*math.pi/5+.5; d.line([(x+math.cos(t)*r*.2,y+math.sin(t)*r*.2),(x+math.cos(t)*r*.64,y+math.sin(t)*r*.64)],fill=(214,118,159,200),width=2)
 # loosely connected subclusters, leave empty spaces and varying silhouette
 centers=[(512+math.cos(i*2.399+tile)*R.uniform(90,320),512+math.sin(i*2.399+tile)*R.uniform(90,300)) for i in range(9)]
 for x,y in centers:
  d.line((512,680,x,y),fill=(96,89,56,255),width=5)
  for i in range(4 if tile<3 else 7):
   xx=x+R.uniform(-100,100); yy=y+R.uniform(-90,90); a=R.uniform(0,6.28)
   for j in range(R.choice([3,5])):
    aa=a+(j-2)*.55; leaf(xx,yy,R.uniform(45,94),R.uniform(12,24),aa)
 if tile<3:
  for x,y in centers:
   for i in range(R.randint(6,10)):
    xx=x+R.uniform(-90,90); yy=y+R.uniform(-90,90); blossom(xx,yy,R.uniform(19,37),R.uniform(0,6.28))
 im=im.resize((S,S),Image.Resampling.LANCZOS); atlas.paste(im,((tile%2)*S,(tile//2)*S))
atlas.save(OUT/'canopy_atlas.png')
# Seamless procedural bark with vertical irregular furrows
W=512; H=1024; x=np.arange(W)[None,:]; y=np.arange(H)[:,None]
noise=rng.normal(0,1,(H,W)); drift=3*np.sin(y*.015)+2*np.sin(y*.043+x*.05)
fur=np.sin((x+drift)*2*np.pi*29/W)+.4*np.sin((x+drift)*2*np.pi*57/W)+.22*np.sin((x+drift)*2*np.pi*101/W)
cloud=np.array(Image.fromarray(np.uint8(rng.uniform(0,255,(32,16)))).resize((W,H),Image.Resampling.BICUBIC))/255-.5
val=15*fur-22*np.maximum(0,fur-.55)+noise*5+cloud*43+7*np.sin(y*.08+x*.04)
bark=Image.fromarray(np.uint8(np.clip(np.stack([112+val,94+val,75+val],axis=-1),0,255))); bark.save(OUT/'bark.png')
woodmat=PBRMaterial(name='Bark | procedural',baseColorTexture=bark,roughnessFactor=.95,metallicFactor=0)
leafmat=PBRMaterial(name='Canopy | alpha cutout',baseColorTexture=atlas,roughnessFactor=.85,metallicFactor=0,doubleSided=True,alphaMode='MASK',alphaCutoff=.42)
# Skeleton is in meters, Y up. Same skeleton shared by all LODs.
branches=[]; tips=[]
def branch(points,radii,depth):
 branches.append((np.array(points,float),np.array(radii),depth))
 return np.array(points,float)
trunk=branch([[0,-.12,0],[.03,.4,-.02],[-.07,1.5,.04],[.03,2.8,.10],[.18,4.2,.02],[.11,5.7,-.14],[.29,7.1,-.09],[.17,8.45,.10],[.31,9.4,.04]],[.39,.27,.235,.205,.16,.115,.077,.038,.009],0)
for i in range(6):
 a=i*math.tau/6+pr.uniform(-.2,.2); v=np.array([math.cos(a),0,math.sin(a)]); branch([v*.13+[0,.34,0],v*.32+[0,.10,0],v*.70+[0,-.015,0],v*.92+[0,-.10,0]],[.12,.09,.045,.006],0)
for i in range(13):
 h=3.35+i*.42; a=i*2.399+pr.uniform(-.32,.32); v=np.array([math.cos(a),0,math.sin(a)]); side=np.array([-v[2],0,v[0]])
 ix=np.searchsorted(trunk[:,1],h)-1; p=mix(trunk[ix],trunk[ix+1],(h-trunk[ix,1])/(trunk[ix+1,1]-trunk[ix,1]));
 extent=(2.75-abs(h-5.6)*.33)*pr.uniform(.84,1.14); rise=pr.uniform(1.05,2.05); end=p+v*extent+[0,rise,0]+side*pr.uniform(-.3,.3)
 rad=(.11-(h-3.3)*.012)*pr.uniform(.87,1.16)
 b=branch([p,p+v*extent*.27+[0,rise*.22,0],p+v*extent*.62+[0,rise*.58,0]+side*.12,end],[rad,rad*.72,rad*.42,.012],1)
 for j in range(5):
  t=.26+j*.145; q=np.interp(t,[0,1],[0,1]); ix=min(2,int(q*3)); start=mix(b[ix],b[ix+1],q*3-ix); sign=(-1)**j
  direction=unit(v*pr.uniform(.2,.95)+side*sign*pr.uniform(.45,1.05)+[0,pr.uniform(.45,1.0),0]); L=pr.uniform(.8,1.35)*(1-.24*j/5); e=start+direction*L
  bb=branch([start,mix(start,e,.47)+[0,.06,0],e],[rad*.38,rad*.22,.007],2)
  for k in range(3):
   start2=mix(bb[1],bb[2],k*.43); dd=unit(direction+side*pr.uniform(-.95,.95)+v*pr.uniform(-.35,.5)+[0,pr.uniform(-.18,.65),0]); ee=start2+dd*pr.uniform(.36,.77)
   branch([start2,mix(start2,ee,.56),ee],[.015,.009,.0025],3); tips.append((ee,dd))
  tips.append((e,direction))
 tips.append((end,unit(end-p)))
for i in range(7):
 a=i*2.4; d=np.array([math.cos(a)*.6,.75,math.sin(a)*.6]); p=trunk[-3]+[0,i*.16,0]; e=p+d*pr.uniform(.85,1.5); branch([p,mix(p,e,.55),e],[.037,.019,.005],2); tips.append((e,d))
# Geometry builders
def woodmesh(lod):
 vs=[]; fs=[]; uv=[]
 for pts,rs,dep in branches:
  if dep> [3,2,1][lod]: continue
  n=([10,7,5][lod] if dep==0 else [7,5,4][lod]); base=len(vs); length=0
  for i,(p,r) in enumerate(zip(pts,rs)):
   dr=pts[min(i+1,len(pts)-1)]-pts[max(0,i-1)]; a,b=basis(dr)
   if i: length+=np.linalg.norm(pts[i]-pts[i-1])
   for k in range(n+1):
    angle=2*math.pi*k/n; scale=1+.065*math.sin(3*angle+dep+i*.35); vs.append(p+r*scale*(a*math.cos(angle)+b*math.sin(angle))); uv.append([k/n,length/(max(.22,rs[0]*8))])
  for i in range(len(pts)-1):
   for k in range(n):
    j=base+i*(n+1)+k; fs.extend([[j,j+1,j+n+1],[j+1,j+n+2,j+n+1]])
  # end caps using existing vertices (no gap at exposed twig ends)
  for k in range(1,n-1): fs.append([base,base+k+1,base+k]); last=base+(len(pts)-1)*(n+1); fs.append([last,last+k,last+k+1])
 m=trimesh.Trimesh(vertices=vs,faces=fs,process=False); m.visual=TextureVisuals(uv=np.array(uv),material=woodmat); return m

def canopymesh(lod):
 r=random.Random(91); vs=[]; fs=[]; uv=[]
 # rank via fixed index; distant LOD still uses same crown envelope
 for i,(p,dr) in enumerate(tips):
  if i%[1,2,5][lod]!=0: continue
  for j in range([3,2,2][lod]):
   center=p+np.array([r.uniform(-.16,.16),r.uniform(-.10,.20),r.uniform(-.16,.16)])
   az=r.uniform(0,math.tau)+j*2.09; elev=r.uniform(-.55,.55); normal=unit([math.cos(az),elev,math.sin(az)]); a,b=basis(normal)
   # local card up aligned to global Y
   if b[1]<0: a=-a;b=-b
   s=r.uniform(.54,.82)*[1,1.30,1.7][lod]; w=s*r.uniform(.88,1.15); h=s*r.uniform(.86,1.20)
   k=len(vs); vs.extend([center-a*w/2-b*h/2,center+a*w/2-b*h/2,center+a*w/2+b*h/2,center-a*w/2+b*h/2]); fs.extend([[k,k+1,k+2],[k,k+2,k+3]])
   t=r.choices([0,1,2,3],[.28,.27,.25,.20])[0]; u=(t%2)*.5; v=1-(t//2+1)*.5; eps=.002; uv.extend([[u+eps,v+eps],[u+.5-eps,v+eps],[u+.5-eps,v+.5-eps],[u+eps,v+.5-eps]])
 m=trimesh.Trimesh(vertices=vs,faces=fs,process=False); m.visual=TextureVisuals(uv=np.array(uv),material=leafmat); return m
stats=[]
for lod in range(3):
 w=woodmesh(lod); c=canopymesh(lod); scene=trimesh.Scene(); scene.add_geometry(w,node_name='Bark',geom_name='Bark'); scene.add_geometry(c,node_name='Canopy',geom_name='Canopy'); name=f'roble_blanco_LOD{lod}.glb'; scene.export(OUT/name); stats.append({'file':name,'triangles':len(w.faces)+len(c.faces),'vertices':len(w.vertices)+len(c.vertices),'bounds_m':scene.bounds.round(3).tolist(),'materials':2}); print(stats[-1])
(OUT/'manifest.json').write_text(json.dumps({'species':'Tabebuia heterophylla','units':'meters','up':'Y','pivot':'ground center','seed':7143,'lods':stats},indent=2))
