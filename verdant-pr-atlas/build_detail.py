#!/usr/bin/env python3
"""Create a fixed 4 m CUDEM pilot at Rio Mameyes. No synthetic river excavation.
CUDEM PRVD02 native heights are preserved in raw.bin. The display/collision
patch is blended into the existing CRM over a 64 m collar; this is NOT an
official vertical datum transformation or a bathymetric river survey.
"""
import hashlib,json,pathlib,urllib.request,shutil
import numpy as np
import rasterio
from rasterio.transform import from_origin
from rasterio.warp import reproject,Resampling
ROOT=pathlib.Path("verdant-pr-atlas/data")
OUT=ROOT/"detail"
URL="https://noaa-nos-coastal-lidar-pds.s3.amazonaws.com/dem/NCEI_ninth_Topobathy_PuertoRico_9525/ncei19_n18x50_w066x00_2022v2.tif"
X,Z,SIZE,STEP,COLLAR=191488,41216,1024,4,64
N=SIZE//STEP+1
def sha(p):return hashlib.sha256(p.read_bytes()).hexdigest()
def run():
    m=json.loads((ROOT/"manifest.json").read_text())
    h=json.loads((ROOT/"hydro/manifest.json").read_text())
    if m["id"]!="pr-crm2023-utm20n-r32-v1" or h["atlas"]!=m["id"]:raise ValueError("Atlas incompatible")
    k=f"{X//8192}_{Z//8192}"
    assert X%128==0 and Z%128==0 and (X+SIZE-1)//8192==X//8192 and (Z+SIZE-1)//8192==Z//8192
    base=np.fromfile(ROOT/"tiles"/(k+".bin"),dtype="<i2").reshape(257,257)
    if np.any(base[(Z%8192)//32:(Z%8192+SIZE)//32+1,(X%8192)//32:(X%8192+SIZE)//32+1]==-32768):raise ValueError("Missing CRM")
    source=pathlib.Path("/tmp/mameyes-cudem.tif")
    if not source.exists():
        with urllib.request.urlopen(URL,timeout=180) as r,source.with_suffix(".part").open("wb") as f:shutil.copyfileobj(r,f)
        source.with_suffix(".part").rename(source)
    raw=np.full((N,N),np.nan,dtype="float32")
    tr=from_origin(m["west"]+X-STEP/2,m["north"]-Z+STEP/2,STEP,STEP)
    with rasterio.open(source) as src:
        if src.width<8000 or src.height<8000:raise ValueError("Unexpected source dimensions")
        # Reproject horizontal coordinates only; preserve source PRVD02 heights.
        reproject(rasterio.band(src,1),raw,src_transform=src.transform,src_crs="EPSG:4269",src_nodata=src.nodata,dst_transform=tr,dst_crs=m["crs"],dst_nodata=np.nan,resampling=Resampling.bilinear,num_threads=2)
    if not np.isfinite(raw).all():raise ValueError("Incomplete CUDEM coverage; do not invent missing elevations")
    if raw.min()<-100 or raw.max()>1500:raise ValueError("Unexpected pilot elevation")
    u=(X%8192+np.arange(N)*STEP)/32;v=(Z%8192+np.arange(N)*STEP)/32
    i=np.floor(u).astype(int);j=np.floor(v).astype(int)
    a=u-i;b=v-j
    A=base[j[:,None],i];B=base[j[:,None],i+1];C=base[j[:,None]+1,i];D=base[j[:,None]+1,i+1]
    aa,bb=np.meshgrid(a,b)
    coarse=np.where(aa+bb<=1,A+(B-A)*aa+(C-A)*bb,D+(C-D)*(1-aa)+(B-D)*(1-bb))
    coords=np.arange(N)*STEP;dist=np.minimum(coords,SIZE-coords);w=np.minimum(dist[:,None],dist[None,:])/COLLAR;w=np.clip(w,0,1);w=w*w*(3-2*w)
    terrain=coarse+(raw-coarse)*w
    # Keep the exact coarse border as float32, rather than rounding to metres.
    OUT.mkdir(exist_ok=True)
    files={}
    for name,a in [("mameyes-raw.bin",raw),("mameyes-terrain.bin",terrain)]:
        p=OUT/name;p.write_bytes(a.astype("<f4").tobytes());files[name]=sha(p)
    fs=json.loads((ROOT/"hydro"/"tiles"/(k+".json")).read_text())
    from shapely.geometry import LineString,box
    river=[]
    for f in fs:
        if f["kind"]!="line" or f["type"]!=460:continue
        line=LineString([(px+(X//8192)*8192,pz+(Z//8192)*8192) for px,pz in f["coordinates"]])
        clip=line.intersection(box(X,Z,X+SIZE,Z+SIZE))
        if clip.is_empty:continue
        for part in ([clip] if clip.geom_type=="LineString" else getattr(clip,"geoms",[])):
            if part.geom_type!="LineString" or part.length<4:continue
            n=max(2,int(np.ceil(part.length/STEP))+1)
            points=[]
            for t in np.linspace(0,1,n):
                p=part.interpolate(float(t),normalized=True);u=(p.x-X)/STEP;v=(p.y-Z)/STEP;i=min(N-2,max(0,int(u)));j=min(N-2,max(0,int(v)));a=u-i;b=v-j
                y=float(raw[j,i]+(raw[j,i+1]-raw[j,i])*a+(raw[j+1,i]-raw[j,i])*b) if a+b<=1 else float(raw[j+1,i+1]+(raw[j+1,i]-raw[j+1,i+1])*(1-a)+(raw[j,i+1]-raw[j+1,i+1])*(1-b))
                points.append([round(p.x,2),round(p.y,2),round(y,3)])
            river.append({"id":f["id"],"name":f["name"],"code":f["code"],"flowdir":f["flowdir"],"points":points,"length":round(part.length,2)})
    if not any("Mameyes" in f["name"] for f in river):raise ValueError("Pilot misses named river")
    p=OUT/"mameyes-profiles.json";p.write_text(json.dumps(river,ensure_ascii=False,separators=(",",":")));files[p.name]=sha(p)
    out={"format":"VERDANT_DETAIL","version":1,"atlas":m["id"],"source":URL,"sourceSha256":sha(source),"sourceVerticalDatum":"PRVD02","baseVerticalDatum":m["vertical_datum"],"patches":[{"id":"mameyes","name":"Río Mameyes · piloto CUDEM","x":X,"z":Z,"size":SIZE,"step":STEP,"samples":N,"collar":COLLAR,"baseTile":k,"files":files,"minimum":float(raw.min()),"maximum":float(raw.max()),"riverProfiles":len(river)}],"note":"Raw source elevations preserved. Display/collision terrain blends to CRM over 64m. No measured river depth, no water discharge and no formal vertical datum conversion."}
    (OUT/"manifest.json").write_text(json.dumps(out,indent=2,ensure_ascii=False))
    print("Detail pilot ready",out,flush=True)
if __name__=="__main__":run()
