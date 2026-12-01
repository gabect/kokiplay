#!/usr/bin/env python3
"""Build immutable PR atlas from NOAA CRM v9 (2023); no invented relief."""
import argparse, hashlib, json, math, pathlib, urllib.request, shutil
import numpy as np
from netCDF4 import Dataset
from rasterio.transform import from_origin
from rasterio.warp import reproject, transform_bounds, Resampling
from pyproj import Transformer

URL="https://www.ngdc.noaa.gov/thredds/fileServer/crm/cudem/crm_vol9_2023.nc"
ID="pr-crm2023-utm20n-r32-v1"
CRS="EPSG:32620"
BOUNDS=(-67.5,17.75,-65.2,18.65)
STEP=32
TILE=256
NODATA=-32768
def sha(p):
    h=hashlib.sha256()
    with p.open("rb") as f:
        for b in iter(lambda:f.read(1024*1024),b""): h.update(b)
    return h.hexdigest()
def read_grid(path):
    with Dataset(path) as ds:
        def coord(kind, names):
            for n,v in ds.variables.items():
                if v.ndim==1 and (n.lower() in names or getattr(v,"standard_name","")==kind): return n,v[:].astype("float64")
            raise ValueError("Missing coordinate "+kind)
        xn,x=coord("longitude",["lon","longitude","x"])
        yn,y=coord("latitude",["lat","latitude","y"])
        candidates=[(n,v) for n,v in ds.variables.items() if v.ndim==2 and set(v.dimensions)=={xn,yn}]
        if not candidates: raise ValueError("No 2D elevation variable")
        candidates.sort(key=lambda p:0 if p[0].lower() in ("z","elevation","altitude","topo","dem") else 1)
        n,v=candidates[0]
        a=np.ma.asarray(v[:],dtype=np.float32).filled(np.nan)
        if v.dimensions==(xn,yn):a=a.T
        if x[0]>x[-1]:x=x[::-1];a=a[:,::-1]
        if y[0]<y[-1]:y=y[::-1];a=a[::-1,:]
        dx=float(np.median(np.diff(x)));dy=float(np.median(-np.diff(y)))
        if dx<=0 or dy<=0 or not np.allclose(np.diff(x),dx,rtol=1e-3) or not np.allclose(-np.diff(y),dy,rtol=1e-3): raise ValueError("Nonregular source grid")
        if not 0.00025<dx<0.00031 or not 0.00025<dy<0.00031: raise ValueError("Unexpected source spacing")
        if not (-69<x.min()<-67 and -66<x.max()<-64 and 16<y.min()<18.1 and 18.4<y.max()<21): raise ValueError("Unexpected source coverage")
        if np.nanmax(a)<1200 or np.nanmax(a)>1600 or np.nanmin(a)>-100:raise ValueError("Elevation range does not match Puerto Rico")
        return a,from_origin(x[0]-dx/2,y[0]+dy/2,dx,dy),n
def build(source,out):
    a,src_transform,var=read_grid(source)
    w,s,e,n=transform_bounds("EPSG:4326",CRS,*BOUNDS,densify_pts=41)
    span=STEP*TILE
    west=math.floor(w/span)*span;north=math.ceil(n/span)*span
    nx=math.ceil((e-west)/span);ny=math.ceil((north-s)/span)
    W=nx*TILE+1;H=ny*TILE+1
    # Grid sample coordinates are exact shared vertices; pixel centres align.
    tr=from_origin(west-STEP/2,north+STEP/2,STEP,STEP)
    grid=np.full((H,W),np.nan,dtype=np.float32)
    reproject(a,grid,src_transform=src_transform,src_crs="EPSG:4326",src_nodata=np.nan,dst_transform=tr,dst_crs=CRS,dst_nodata=np.nan,resampling=Resampling.bilinear,num_threads=2)
    def encode(a):
        return np.where(np.isfinite(a),np.clip(np.rint(np.nan_to_num(a)), -32767,32767),NODATA).astype("<i2")
    if np.nanmax(grid)<1200:raise ValueError("Main island missing from output")
    out.mkdir(parents=True,exist_ok=True);(out/"tiles").mkdir(exist_ok=True)
    for old in (out/"tiles").glob("*.bin"):old.unlink()
    tiles={}
    for j in range(ny):
        for i in range(nx):
            a=grid[j*TILE:j*TILE+TILE+1,i*TILE:i*TILE+TILE+1]
            if not np.isfinite(a).any():continue
            p=out/"tiles"/f"{i}_{j}.bin";p.write_bytes(encode(a).tobytes());tiles[f"{i}_{j}"]={"sha256":sha(p)}
    overview=grid[::8,::8];p=out/"overview.bin";p.write_bytes(encode(overview).tobytes())
    tf=Transformer.from_crs("EPSG:4326",CRS,always_xy=True)
    landmarks=[]
    for name,lon,lat in [("Cerro de Punta",-66.5917,18.1722),("El Yunque",-65.785,18.31),("Guánica",-66.908,17.972),("San Juan",-66.1057,18.4655),("Arecibo",-66.7157,18.472),("Mayagüez",-67.145,18.201),("Ponce",-66.614,18.012),("Vieques",-65.44,18.12),("Culebra",-65.30,18.30)]:
        x,y=tf.transform(lon,lat);landmarks.append(dict(name=name,x=x-west,z=north-y,lon=lon,lat=lat))
    m=dict(format="VERDANT_ATLAS",version=1,id=ID,source=URL,source_sha256=sha(source),variable=var,crs=CRS,vertical_datum="Mean Sea Level (NOAA CRM)",units="metres",west=west,north=north,step=STEP,tileCells=TILE,nx=nx,ny=ny,width=W,height=H,nodata=NODATA,overview=dict(step=STEP*8,width=overview.shape[1],height=overview.shape[0],sha256=sha(p)),tiles=tiles,landmarks=landmarks,minimum=float(np.nanmin(grid)),maximum=float(np.nanmax(grid)))
    (out/"manifest.json").write_text(json.dumps(m,indent=2),encoding="utf-8")
    print("Built",len(tiles),"tiles; grid",W,H,"peak",m["maximum"])
if __name__=="__main__":
    p=argparse.ArgumentParser();p.add_argument("--source",type=pathlib.Path,default=pathlib.Path("/tmp/crm_vol9_2023.nc"));p.add_argument("--out",type=pathlib.Path,default=pathlib.Path("verdant-pr-atlas/data"));args=p.parse_args()
    if not args.source.exists():
        req=urllib.request.Request(URL,headers={"User-Agent":"VERDANT geographic atlas / NOAA data download"})
        with urllib.request.urlopen(req,timeout=120) as r,args.source.with_suffix(".part").open("wb") as f:shutil.copyfileobj(r,f)
        args.source.with_suffix(".part").rename(args.source)
    build(args.source,args.out)
