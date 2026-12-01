#!/usr/bin/env python3
"""Freeze official USGS NHD geometries into the NOAA atlas coordinate system.
Cartographic masks are NOT hydraulic water surfaces or measured river widths.
"""
import json, hashlib, pathlib, urllib.parse, urllib.request, time, math
from collections import defaultdict, Counter
from datetime import datetime, timezone
from pyproj import Transformer
from shapely import make_valid, force_2d
from shapely.geometry import shape, box
from shapely.ops import transform
from PIL import Image, ImageDraw
ROOT=pathlib.Path("verdant-pr-atlas/data")
OUT=ROOT/"hydro"
API="https://hydro.nationalmap.gov/arcgis/rest/services/nhd/MapServer"
LAYERS={6:("FTYPE IN (460,336,558,420,334,468)", "PERMANENT_IDENTIFIER,GNIS_NAME,GNIS_ID,FTYPE,FCODE,REACHCODE,FLOWDIR,INNETWORK,MAINPATH"),9:("FTYPE IN (460,336,343,537,431)", "PERMANENT_IDENTIFIER,GNIS_NAME,GNIS_ID,FTYPE,FCODE,ELEVATION"),12:("FTYPE IN (390,436,466,493)", "PERMANENT_IDENTIFIER,GNIS_NAME,GNIS_ID,FTYPE,FCODE,REACHCODE,ELEVATION")}
def request(layer,params):
    url=f"{API}/{layer}/query?"+urllib.parse.urlencode(params)
    for attempt in range(5):
        try:
            req=urllib.request.Request(url,headers={"User-Agent":"VERDANT geographic atlas (USGS NHD)","Accept":"application/json"})
            with urllib.request.urlopen(req,timeout=100) as r: data=json.load(r)
            if "error" in data:raise RuntimeError(str(data["error"]))
            return data
        except Exception:
            if attempt==4:raise
            time.sleep(2**attempt)
def features(layer,bounds):
    where,fields=LAYERS[layer]
    params={"where":where,"geometry":",".join(map(str,bounds)),"geometryType":"esriGeometryEnvelope","inSR":4326,"spatialRel":"esriSpatialRelIntersects","returnIdsOnly":"true","f":"json"}
    ids=sorted(set(request(layer,params).get("objectIds") or []))
    if layer==6 and len(ids)<1000:raise RuntimeError("Incomplete NHD river source: "+str(len(ids)))
    if layer==12 and len(ids)<10:raise RuntimeError("Incomplete NHD waterbody source")
    print("NHD layer",layer,"features",len(ids),flush=True)
    for i in range(0,len(ids),100):
        batch=ids[i:i+100]
        data=request(layer,{"objectIds":",".join(map(str,batch)),"outFields":"OBJECTID,"+fields,"returnGeometry":"true","returnZ":"false","returnM":"false","outSR":4326,"f":"geojson"})
        fs=data.get("features",[])
        if data.get("exceededTransferLimit") or len(fs)!=len(batch):raise RuntimeError(f"Incomplete query layer {layer}, batch {i}: {len(fs)}/{len(batch)}")
        yield from fs
def parts(g,kind):
    if g.is_empty:return
    if g.geom_type==kind:yield g
    elif hasattr(g,"geoms"):
        for p in g.geoms:yield from parts(p,kind)
def save_json(path,data):
    path.write_text(json.dumps(data,ensure_ascii=False,separators=(",",":")),encoding="utf-8")
    return hashlib.sha256(path.read_bytes()).hexdigest()
def digest(path):return hashlib.sha256(path.read_bytes()).hexdigest()
def paint(features,path,width,height,scale,ox=0,oz=0):
    im=Image.new("RGBA",(width,height));d=ImageDraw.Draw(im)
    def points(a):return [((x-ox)*scale,(z-oz)*scale) for x,z in a]
    # Preserve holes, even when overlapping another feature.
    for f in features:
        if f["kind"]!="polygon":continue
        color=(86,139,106,175) if f["type"]==466 else (148,135,104,220) if f["type"]==343 else (32,154,203,235)
        rings=f["coordinates"];mask=Image.new("L",(width,height));md=ImageDraw.Draw(mask);md.polygon(points(rings[0]),fill=color[3])
        for ring in rings[1:]:md.polygon(points(ring),fill=0)
        im.paste(color,(0,0,width,height),mask)
    for f in features:
        if f["kind"]!="line" or f["type"] not in (460,336,468):continue
        code=f["code"];color=(119,192,219,205) if code in (46003,46007) else (54,186,236,245)
        d.line(points(f["coordinates"]),fill=color,width=1 if code in (46003,46007) else 2)
    im.save(path,optimize=True)
def build():
    m=json.loads((ROOT/"manifest.json").read_text())
    if m["id"]!="pr-crm2023-utm20n-r32-v1":raise RuntimeError("Atlas incompatible")
    span=m["step"]*m["tileCells"];W=m["nx"]*span;H=m["ny"]*span
    t=Transformer.from_crs("EPSG:4326",m["crs"],always_xy=True)
    inv=Transformer.from_crs(m["crs"],"EPSG:4326",always_xy=True)
    bounds=inv.transform_bounds(m["west"],m["north"]-H,m["west"]+W,m["north"],densify_pts=41)
    def project(x,y,z=None):
        a,b=t.transform(x,y);return a-m["west"],m["north"]-b
    OUT.mkdir(exist_ok=True);(OUT/"tiles").mkdir(exist_ok=True)
    all_features=[];per=defaultdict(list);counts=Counter();names={};skipped=0
    def coords(g,kind,ox=0,oz=0):
        def xy(seq):return [[round(x-ox,2),round(z-oz,2)] for x,z,*_ in seq]
        return xy(g.coords) if kind=="LineString" else [xy(g.exterior.coords)]+[xy(r.coords) for r in g.interiors]
    for layer in LAYERS:
        kind="LineString" if layer==6 else "Polygon"
        for feat in features(layer,bounds):
            p={k.lower():v for k,v in feat.get("properties",{}).items()}
            if not feat.get("geometry"):skipped+=1;continue
            g=make_valid(transform(project,force_2d(shape(feat["geometry"])))).intersection(box(0,0,W,H))
            meta={"id":str(p.get("permanent_identifier") or f"{layer}:{p.get('objectid')}"),"name":p.get("gnis_name") or "", "type":int(p.get("ftype") or 0),"code":int(p.get("fcode") or 0),"kind":"line" if layer==6 else "polygon","layer":layer,"reach":p.get("reachcode"),"flowdir":p.get("flowdir"),"inNetwork":p.get("innetwork"),"mainPath":p.get("mainpath"),"elevation":p.get("elevation")}
            for geom in parts(g,kind):
                if geom.is_empty:continue
                counts[str(layer)]+=1
                all_features.append({**meta,"coordinates":coords(geom,kind)})
                if meta["name"] and meta["type"] in (460,390,436,493):
                    score=geom.length if kind=="LineString" else geom.area
                    key=(meta["name"],meta["kind"])
                    if score>names.get(key,{}).get("score",-1):
                        pt=geom.interpolate(.5,normalized=True) if kind=="LineString" else geom.representative_point()
                        names[key]={"name":meta["name"],"kind":meta["kind"],"type":meta["type"],"x":round(pt.x,2),"z":round(pt.y,2),"score":score}
                x0,z0,x1,z1=geom.bounds
                for j in range(max(0,math.floor(z0/span)),min(m["ny"]-1,math.floor(z1/span))+1):
                    for i in range(max(0,math.floor(x0/span)),min(m["nx"]-1,math.floor(x1/span))+1):
                        key=f"{i}_{j}"
                        if key not in m["tiles"]:continue
                        for part in parts(geom.intersection(box(i*span,j*span,(i+1)*span,(j+1)*span)),kind):
                            per[key].append({**meta,"coordinates":coords(part,kind,i*span,j*span)})
    if counts["6"]<1000 or counts["12"]<10:raise RuntimeError("Clipped coverage too small")
    for p in (OUT/"tiles").glob("*"):p.unlink()
    tiles={}
    for k,fs in per.items():
        p=OUT/"tiles"/(k+".json");h=save_json(p,fs)
        png=OUT/"tiles"/(k+".png");paint(fs,png,2048,2048,2048/span)
        tiles[k]={"features":len(fs),"vectorSha256":h,"maskSha256":digest(png)}
    p=OUT/"overview.png";paint(all_features,p,2048,round(H/W*2048),2048/W)
    landmarks=sorted(({k:v for k,v in n.items() if k!="score"} for n in names.values()),key=lambda n:(n["name"],n["kind"]))
    out={"format":"VERDANT_HYDROGRAPHY","version":1,"atlas":m["id"],"source":API,"downloadedAt":datetime.now(timezone.utc).isoformat(),"layers":list(LAYERS),"counts":dict(counts),"skippedNullGeometry":skipped,"span":span,"tiles":tiles,"landmarks":landmarks,"overviewSha256":digest(p),"note":"Geographic vector snapshot; masks are map symbols, not measured water widths, depths or surface elevations. Flow direction retained from NHD."}
    save_json(OUT/"manifest.json",out)
    print("Hydrography built",counts,"tiles",len(tiles),"named features",len(landmarks),flush=True)
if __name__=="__main__":build()
