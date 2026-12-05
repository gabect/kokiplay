// Original art for the illustrated Borikén world. All models are built in metres
// (trees in units of their seeded height) and share the game's resource locations.
const TAU = Math.PI * 2;
const radial = (angle, radius, y) => [Math.cos(angle) * radius, y, Math.sin(angle) * radius];
const offset = (p, d) => p.map((v, i) => v + d[i]);

class PaintedMesh {
  constructor(T) {
    this.T = T;
    this.positions = [];
    this.colors = [];
    this.motion = [];
    this.indices = [];
    this.inks = new Map();
  }
  point(p, ink, sway = 0, root = 0) {
    if (!this.inks.has(ink)) this.inks.set(ink, new this.T.Color(ink).toArray());
    this.positions.push(...p);
    this.colors.push(...this.inks.get(ink));
    this.motion.push(sway, root);
    return this.positions.length / 3 - 1;
  }
  strip(lower, upper) {
    for (let i = 0; i < lower.length; i++) {
      const j = (i + 1) % lower.length;
      this.indices.push(lower[i], upper[i], lower[j], lower[j], upper[i], upper[j]);
    }
  }
  // Profiles run bottom to top. A callback can paint or scallop each ring.
  rings(count, rows, sample) {
    let previous;
    for (let row = 0; row < rows; row++) {
      const current = Array.from({length: count}, (_, i) => this.point(...sample(row, i, TAU * i / count)));
      if (previous) this.strip(previous, current);
      previous = current;
    }
  }
  solid(center, scale, ink, segments = 10, rows = 6, sway = 0) {
    this.rings(segments, rows + 1, (j, i, a) => {
      const lat = Math.PI * (j / rows - .5), r = Math.cos(lat);
      return [offset(center, [Math.cos(a)*scale[0]*r, Math.sin(lat)*scale[1], Math.sin(a)*scale[2]*r]), ink, sway];
    });
  }
  tube(points, radii, ink, sides = 7, weight = 0) {
    const T = this.T;
    let frame;
    this.rings(sides, points.length, (j, i, a) => {
      if (!i) {
        const v = new T.Vector3(...points[Math.min(j+1, points.length-1)]).sub(new T.Vector3(...points[Math.max(j-1,0)])).normalize();
        const n = new T.Vector3().crossVectors(Math.abs(v.y)>.9 ? new T.Vector3(0,0,1) : new T.Vector3(0,1,0), v).normalize();
        frame = [n, new T.Vector3().crossVectors(n,v)];
      }
      const p = new T.Vector3(...points[j]).addScaledVector(frame[0], radii[j]*Math.cos(a)).addScaledVector(frame[1], radii[j]*Math.sin(a));
      return [p.toArray(), ink, weight*j/(points.length-1)];
    });
  }
  // A folded, tapered blade. Its two painted planes meet along the raised midrib.
  leaf(base, angle, length, rise, width, colors, bend = .55, weight = 1) {
    const at = (forward,y,side) => offset(base, [
      Math.cos(angle)*forward-Math.sin(angle)*side, y, Math.sin(angle)*forward+Math.cos(angle)*side
    ]);
    const foot=this.point(base,colors[0]),tip=this.point(at(length,rise,0),colors[1],weight);
    const l=this.point(at(length*.32,rise*bend,-width),colors[0],weight*.42);
    const r=this.point(at(length*.32,rise*bend,width),colors[1],weight*.42);
    const mid=this.point(at(length*.36,rise*bend+width*.48,0),colors[1],weight*.42);
    if(this.distant){
      this.indices.push(foot,l,mid,l,tip,mid,foot,mid,r,mid,tip,r);return;
    }
    const shoulder=rise*(bend*.39+.59);
    const l2=this.point(at(length*.69,shoulder,-width*.58),colors[0],weight*.74);
    const r2=this.point(at(length*.72,shoulder,width*.55),colors[1],weight*.76);
    this.indices.push(foot,l,mid,foot,mid,r,l,l2,mid,mid,l2,tip,mid,tip,r2,mid,r2,r);
  }
  petal(center,a,pink){
    const at=(r,w,y)=>offset(center,[Math.cos(a)*r-Math.sin(a)*w,y,Math.sin(a)*r+Math.cos(a)*w]);
    const ink=pink?0xf3a8b2:0xfff6dd,lip=pink?0xffccc6:0xffffec;
    const core=this.point(center,ink,.46);
    const ring=[[.038,-.022,.022],[.078,-.044,.044],[.109,-.028,.052],[.117,0,.050],[.107,.028,.051],[.078,.043,.042],[.038,.021,.023]];
    const ids=ring.map(([r,w,y])=>this.point(at(r,w,y),r>.08?lip:ink,.50));
    for(let i=1;i<ids.length;i++)this.indices.push(core,ids[i],ids[i-1]);
  }
  finish(name) {
    const T=this.T, g=new T.BufferGeometry();
    g.setAttribute('position',new T.Float32BufferAttribute(this.positions,3));
    g.setAttribute('color',new T.Float32BufferAttribute(this.colors,3));
    g.setAttribute('paintMotion',new T.Float32BufferAttribute(this.motion,2));
    g.setIndex(this.indices);
    g.computeVertexNormals();
    g.computeBoundingSphere();
    g.name=name;
    return g;
  }
}

const bark = [0x815436,0xb97c46,0xd6a15c];
// A winding crown edge with overhanging scallops and an underside. Each crown
// is a single volume, so it also casts its drawn silhouette onto the ground.
function crown(m, center, rx, ry, rz, palette, phase) {
  const rings=m.distant?[[.08,-.63],[1,-.18],[.78,.53],[.05,.97]]:[[.04,-.64],[.73,-.60],[1,-.23],[.93,.31],[.62,.77],[.06,.98]];
  m.rings(m.distant?10:20,rings.length,(row,i,a)=>{
    const [r,y]=rings[row];
    const flute=Math.cos(7*a+phase);
    const spread=r*(1+.085*flute+.065*Math.sin(3*a+phase)+.045*Math.cos(5*a-.5));
    const lip=(row===1||row===2) ? .23*flute : .045*Math.sin(4*a+phase);
    return [offset(center,[rx*spread*Math.cos(a),ry*(y+lip),rz*spread*Math.sin(a)]),
      palette[m.distant?(row===0?0:row===1?1:2):row<2?0:row<4?1:2],.15+.08*row];
  });
  if(m.distant)return;
  // Little broken pairs of leaf strokes following the top/front of the crown.
  for(let j=0;j<5;j++){
    const a=phase+j*2.4;
    const p=offset(center,[Math.cos(a)*rx*.68,ry*.66,Math.sin(a)*rz*.68]);
    m.leaf(p,a+.62,rx*.20,-ry*.21,rz*.047,[palette[2],palette[2]],.6,.55);
    m.leaf(p,a-.38,rx*.15,-ry*.15,rz*.036,[palette[2],palette[2]],.6,.55);
  }
}

function trunk(m, profile, girth, ink, palm=false) {
  m.rings(10,profile.length,(j,i,a)=>{
    const [x,y,z,r]=profile[j];
    const groove=1+.065*Math.sin(a*3+y*4);
    return [[x+Math.cos(a)*r*girth*groove,y,z+Math.sin(a)*r*girth*groove],ink,0,j===0?1:0];
  });
  if(m.distant)return;
  // Arcs follow the trunk's taper and bend. Their line weight vanishes at both ends.
  function onBark(angle,y){
    let j=1;while(j<profile.length-1&&profile[j][1]<y)j++;
    const lo=profile[j-1],hi=profile[j],t=Math.max(0,Math.min(1,(y-lo[1])/(hi[1]-lo[1])));
    const mix=(i)=>lo[i]+(hi[i]-lo[i])*t;
    const r=mix(3)*girth*(1.016+.065*Math.sin(angle*3+y*4));
    return [mix(0)+Math.cos(angle)*r,y,mix(2)+Math.sin(angle)*r];
  }
  for(let j=0;j<(palm?7:5);j++){
    const y=(palm?.09:.065)+j*(palm?.121:.105),start=j*2.17;
    for(let k=0;k<2;k++){
      let prev;
      for(let n=0;n<=8;n++){
        const t=n/8,a=start+k*3.05+(t-.5)*(palm?2.7:2.25);
        const lineY=y+(palm?.009:.026)*Math.sin(t*Math.PI*2.4+j*.45);
        const w=(palm?.0065:.011)*Math.sin(Math.PI*t);
        const c=palm?0xab713f:ink===0x998c60?0xc5b780:0xd4a362;
        const pair=[m.point(onBark(a,lineY-w),c),m.point(onBark(a,lineY+w),c)];
        if(prev)m.indices.push(prev[0],prev[1],pair[0],pair[0],prev[1],pair[1]);
        prev=pair;
      }
    }
  }
}

function buttresses(m, source) {
  for(const root of source.rootProfiles){
    let prev;
    for(let j=0;j<=5;j++){
      const t=j/5,a=root.a+root.curve*Math.sin(t*Math.PI)+.06*Math.sin(5*t);
      const k=source.rootSpread/source.height,d=(.78+root.length*t)*k;
      const w=((1-t)**.8*.46+.045)*root.width*k;
      const y=(root.ridge*(1-t)**2.35+.025)/source.height;
      const edge=(s,h,ink)=>m.point([Math.cos(a)*d-Math.sin(a)*s,h,Math.sin(a)*d+Math.cos(a)*s],ink,0,1);
      const curr=[edge(-w,-.006,bark[0]),edge(0,y,bark[2]),edge(w,-.006,bark[1])];
      if(prev)for(let i=0;i<2;i++)m.indices.push(prev[i],curr[i],prev[i+1],prev[i+1],curr[i],curr[i+1]);
      prev=curr;
    }
  }
}

function palmFrond(m, center, a, length, height, index) {
  const dark=index%2?0x378541:0x2f7842, light=index%2?0x85c740:0x64b83e;
  const points=(t,w,mid=false)=>offset(center,[
    Math.cos(a)*length*t-Math.sin(a)*w,
    height*(Math.sin(Math.PI*t)*.78-t*.64)+(mid?.012:0),
    Math.sin(a)*length*t+Math.cos(a)*w
  ]);
  let prev;
  const ribs=m.distant?5:12;
  for(let i=0;i<=ribs;i++){
    const t=i/ribs;
    // Stepped notches cut through the outline on both sides of the frond.
    const w=length*.195*Math.pow(Math.max(0,Math.sin(Math.PI*t)),.68)*(i%2?.67:1);
    const current=[m.point(points(t,-w),dark,.35+t*.65),m.point(points(t,0,true),light,.35+t*.65),m.point(points(t,w),light,.35+t*.65)];
    if(prev)for(let j=0;j<2;j++)m.indices.push(prev[j],current[j],prev[j+1],prev[j+1],current[j],current[j+1]);
    prev=current;
  }
}

// Forms are keyed by the species the island ecology actually placed.
const TREE = {
  ceiba:        {radius:.03, width:.40, fork:.44, cap:.87, depth:.14, bark:0x998c60, leaf:[0x247451,0x489941,0x89b951]},
  yagrumo:      {radius:.013,width:.23, fork:.67, cap:.90, depth:.09, bark:0xc6b780, leaf:[0x468c73,0x78b889,0xb4d99b]},
  roble:        {radius:.019,width:.24, fork:.53, cap:.88, depth:.14, bark:0x947451, leaf:[0x327650,0x62a24a,0xacc268]},
  almacigo:     {radius:.024,width:.31, fork:.43, cap:.83, depth:.11, bark:0xb65f3c, leaf:[0x4c7336,0x79973f,0xacb951],lean:.042},
  ucar:         {radius:.028,width:.37, fork:.42, cap:.81, depth:.08, bark:0x695749, leaf:[0x485e37,0x6e853e,0xa2a954]},
  pisonia:      {radius:.025,width:.27, fork:.22, cap:.82, depth:.12, bark:0xb0a78b, leaf:[0x617a46,0x8a9b57,0xb9bf70],stems:3},
  tabonuco:     {radius:.026,width:.28, fork:.65, cap:.91, depth:.14, bark:0xa89c7f, leaf:[0x245f48,0x398442,0x76a549]},
  motillo:      {radius:.027,width:.30, fork:.51, cap:.86, depth:.15, bark:0x6d5946, leaf:[0x245c47,0x447d43,0x759c50]},
  palo_colorado:{radius:.028,width:.26, fork:.43, cap:.84, depth:.12, bark:0x934f39, leaf:[0x345f43,0x557b43,0x87a54b],lean:.075},
  bosque_enano: {radius:.032,width:.36, fork:.28, cap:.72, depth:.13, bark:0x746647, leaf:[0x355f48,0x567d4a,0x8ba752],lean:.16,stems:3},
  mangle_rojo:  {radius:.042,width:.30, fork:.46, cap:.83, depth:.13, bark:0x7d5542, leaf:[0x1d654b,0x448a47,0x86ad56]},
  mangle_negro: {radius:.025,width:.26, fork:.46, cap:.84, depth:.13, bark:0x4e4942, leaf:[0x466c53,0x68895e,0x9cae70]},
  mangle_blanco:{radius:.022,width:.23, fork:.43, cap:.88, depth:.14, bark:0xb1a88a, leaf:[0x50815b,0x76a36c,0xacc880]},
  mangle_boton: {radius:.024,width:.29, fork:.28, cap:.77, depth:.11, bark:0x837662, leaf:[0x406d5a,0x729980,0xa8b99a],lean:.06,stems:3},
  uva_playa:    {radius:.026,width:.33, fork:.24, cap:.74, depth:.13, bark:0xa48163, leaf:[0x37785c,0x61a36a,0x9fc47a],lean:.08,stems:3}
};
function fanPalm(m,top,a,length){
  const hand=offset(top,radial(a,length*.36,.07));
  m.tube([top,hand],[.009,.005],0x719447,4);
  for(let k=-3;k<=3;k++){
    m.leaf(hand,a+k*.205,length*(.63-.044*Math.abs(k)),.014-.024*Math.abs(k),length*.070,[0x3f8651,0x8ebb61],-1.6,.8);
  }
}
function cactusStem(m,base,height,radius){
  const levels=[[0,.86],[.12,1],[.80,1],[.93,.96],[.982,.61],[1,.08]];
  m.rings(m.distant?8:16,levels.length,(j,i,a)=>{
    const [t,r]=levels[j],rib=m.distant?1:i%2?.84:1;
    const ink=i%4<2?0x3f7960:0x75a36c;
    return [offset(base,radial(a,radius*r*rib,height*t)),ink];
  });
}
function treeGeometry(T,species,source,level=0) {
  const m=new PaintedMesh(T);m.distant=level>0;
  if(species.startsWith('palma_')){
    const fan=species==='palma_sombrero',royal=species==='palma_real',bend=fan?.028:royal?.019:.086;
    const radius=fan?.029:royal?.024:.019,top=[bend,.91,.013];
    trunk(m,[[0,-.008,0,1.23],[0,.11,0,1.06],[bend*.14,.31,.004,royal?1.37:.96],[bend*.4,.52,.007,.91],[bend*.76,.74,.011,.77],[...top,.72]],
      radius,fan?0xb38a56:royal?0xc2b497:0x99846c,true);
    if(royal)m.tube([[bend*.72,.70,.010],top],[radius*.86,radius*.76],0x638c3d,7);
    const count=fan?8:royal?11:8;
    for(let j=0;j<count;j++){
      const a=j*TAU/count+.14,length=(royal?.29:fan?.30:.33)+(j%3)*.024;
      if(fan&&level<2)fanPalm(m,top,a,length);
      else if(level===2)m.leaf(top,a,length,-.055,fan?.068:.043,[0x36824a,0x87c649],-1.6,.7);
      else palmFrond(m,offset(top,[0,(j%2)*.014,0]),a,length,.14+(j%2)*.09,j);
    }
  }else if(species==='cactus'){
    cactusStem(m,[0,0,0],.99,.057);
    for(let j=0;j<(level===2?2:3);j++){
      const a=j*2.30+.44,y=.27+j*.105,elbow=radial(a,.145+(j%2)*.032,y+.09);
      m.tube([[0,y+.012,0],radial(a,.094,y-.006),elbow],[.036,.037,.034],0x56865e,6);
      cactusStem(m,elbow,.32+(j%2)*.13,.037);
    }
  }else{
    const p=TREE[species]||TREE.tabonuco,r=source?source.trunkRadius/source.height:p.radius;
    const w=p.width,lean=p.lean||0,branches=p.stems||5;
    if(species==='mangle_rojo'){
      for(let j=0;j<(level===2?4:7);j++){
        const a=j*TAU/(level===2?4:7)+.27;
        m.tube([[0,.38,0],radial(a,.11,.36),radial(a+.12,.21,.20),radial(a+.19,.31,-.02)],[.029,.022,.016,.010],p.bark,5);
      }
    }
    if(level===2){
      m.tube([[0,species==='mangle_rojo'?.21:0,0],[lean*.3,.38,0],[lean,.76,.014]],[r,r*.76,r*.32],p.bark,6);
      crown(m,[lean,p.cap-.125,0],w*1.53,p.depth*1.2,w*1.38,p.leaf,.6);
      const cap=species==='roble'?[0x8b9265,0xd19ca5,0xebaeb7]:p.leaf;
      crown(m,[lean+.028,p.cap,.025],w*.98,p.depth,w*.92,cap,2.1);
    }else{
      const start=species==='mangle_rojo'?.22:-.008;
      trunk(m,[[0,start,0,1.11],[lean*.12,Math.max(start+.035,.11),0,1],[lean*.23,Math.max(start+.06,p.fork-.08),.006,.85],[lean*.8,p.fork+.09,0,.68],[lean+.017,p.cap-.14,.014,.36]],r,p.bark);
      if(source)buttresses(m,source);
      if(species==='tabonuco'||species==='motillo'){
        for(let j=0;j<4;j++)m.tube([radial(j*1.57,.071,0),radial(j*1.57,.032,.045),[0,.15,0]],[.007,.016,.021],p.bark,5);
      }
      for(let j=0;j<branches;j++){
        const a=j*TAU/branches+.3*Math.sin(j*4.8),end=offset(radial(a,w*(.61+.27*(j%2)),p.cap-.17+(j%3)*.045),[lean,0,0]);
        const base=[lean*.37,p.stems?.026:p.fork+(j%3)*.034,0];
        const elbow=offset(radial(a-.22,w*.36,p.fork+.12),[lean*.67,0,0]);
        m.tube([base,elbow,end],[r*(p.stems?.72:.56),r*.39,r*.13],p.bark,level?5:7);
        if(species==='yagrumo'){
          for(let k=0;k<6;k++)m.leaf(end,a+k*TAU/6,.16,.047-(k%2)*.064,.037,[0x68a477,0xb1d598],1,.75);
        }else{
          const rad=w*(p.stems?.71:.65);
          crown(m,end,rad,p.depth,rad*.92,p.leaf,j+.5);
          if(species==='uva_playa'&&level===0){
            for(let k=0;k<3;k++)m.solid(offset(end,radial(a+k*.76,rad*.66,.045)),[.072,.023,.067],k===1?0x97b568:0x6f9f62,8,3,.44);
          }
          if(species==='roble'&&j%2===0)crown(m,offset(end,[.032,.074,.040]),rad*.5,.043,rad*.46,[0xb17a91,0xe49cb2,0xffc7c2],j);
        }
      }
      crown(m,[lean+.01,p.cap,.014],w*.77,p.depth,w*.72,p.leaf,1.2);
    }
  }
  return m.finish('Borikén · '+species);
}

function groundGeometry(T,kind,level=0) {
  const m=new PaintedMesh(T);
  if(kind==='agave'){
    m.distant=level>0;
    const count=level?8:17;
    for(let i=0;i<count;i++){
      const inner=i%3===0,a=i*2.4,base=radial(a,.033,.022);
      m.leaf(base,a,inner?.28:.56,inner?.74:.47,.095,[0x568779,0x9fb579],.68);
    }
    return m.finish('Maguey');
  }
  if(level>0){
    m.distant=true;
    for(let i=0;i<6;i++)m.leaf(radial(i*2.4,.18,0),i*2.4,.32,.50+(i%3)*.11,.10,[0x3f8c34,0x76b03e],.74);
    if(kind==='flowers')for(let j=0;j<3;j++)m.leaf([.08,.48,0],j*2.1,.16,.03,.07,[0xffd8ae,0xffe6bf],1,.4);
    return m.finish('Grama distante');
  }
  if(kind==='rock'){
    const rings=[[.62,-.58],[1,-.24],[.94,.22],[.67,.65],[.24,.78],[.015,.79]];
    const stone=[0x647777,0x829191,0x98a6a1,0xb2b9a6,0xc0c6b1,0xc0c6b1];
    function contour(j,i){
      const a=i*TAU/9,[r,h]=rings[j],n=1+.15*Math.sin(3*a+.42)+.06*Math.cos(5*a+.9);
      return [Math.cos(a)*r*n+.09*h,h+.07*Math.cos(a*3+.3)*r,Math.sin(a)*r*n];
    }
    m.rings(9,rings.length,(j,i)=>[contour(j,i),stone[j]]);
    // Follow the actual facet diagonals with narrow, branching mineral seams.
    for(const i of [0,3,6]){
      const line=[contour(4,i+1),contour(3,i),contour(2,i),contour(1,i-1)];
      const lifted=line.map(([x,y,z])=>[x*1.012,y+.006,z*1.012]);
      m.tube(lifted,[.007,.016,.013,.003],0x637674,4);
      m.tube([lifted[1],contour(3,i+1)],[.009,.001],0x687a74,4);
    }
  }else if(kind==='shrub'){
    for(let j=0;j<11;j++)m.leaf([0,-.52,0],j*2.4, .75+(j%3)*.12,.63+(j%4)*.21,.19,[0x36834b,0x73b64a],.95);
  }else{
    const fern=kind==='fern',flowers=kind==='flowers';
    const clumps=flowers?2:3;
    for(let c=0;c<clumps;c++){
      const x=[0,-.63,.54][c],z=[0,.36,.47][c],mult=c===0?1:.72;
      for(let j=0;j<(fern?7:8);j++){
        const a=j*2.4+c*1.72;
        const p=offset([x,0,z],radial(a,.135*mult,0));
        if(fern){
          m.leaf(p,a,(.46+.05*(j%3))*mult,.37*mult,.072,[0x28785a,0x6cb247],1.28);
          for(let k=1;k<=2;k++){
            const base=offset(p,radial(a,.12*k*mult,(.19+.05*k)*mult));
            for(let s of [-1,1])m.leaf(base,a+s*.7,.20*mult,.07*mult,.042,[0x378452,0x77b749],.93);
          }
        }else{
          const colors=j%3===1?[0x478e27,0x91bc35]:[0x358539,0x68b03a];
          m.leaf(p,a,(.22+.09*(j%4))*mult,(.42+.12*(j%4))*mult,(.082+.018*(j%3))*mult,colors,.64);
        }
      }
      if(flowers){
        for(let j=0;j<3;j++){
          const pos=offset([x,0,z],radial(j*2.4+.2,.20+j*.07,.43+(j%2)*.13));
          m.tube([[pos[0]*.94,.06,pos[2]*.94],pos],[.013,.009],0x599343,4,.44);
          for(let k=0;k<5;k++)m.petal(pos,k*TAU/5+j,c===1);
          m.solid(offset(pos,[0,.025,0]),[.043,.029,.043],0xffc852,6,3,.5);
        }
      }
    }
  }
  return m.finish(kind);
}

// The same ink ramp lights the ground, the cast shadows and the painted models.
// Normal and directionalLights are both in view space in Three's material shaders.
export const paintedDay = {value:1};
export function addPaintLighting(shader) {
  shader.uniforms.uPaintDay=paintedDay;
  shader.fragmentShader='uniform float uPaintDay;\n'+shader.fragmentShader.replace(
    '#include <shadowmap_pars_fragment>', '#include <shadowmap_pars_fragment>\n#include <shadowmask_pars_fragment>');
}
export const paintLight = `
  float facing = .75;
  #if NUM_DIR_LIGHTS > 0
    facing = dot(normal, directionalLights[0].direction);
  #endif
  float edge = min(.085,.018 + fwidth(facing)*.65);
  float sunlight = smoothstep(.10-edge,.10+edge,facing) * smoothstep(.26,.68,getShadowMask());
  vec3 paintShade = mix(vec3(.24,.32,.50),vec3(.38,.52,.61),uPaintDay);
  vec3 paintSun = mix(vec3(.37,.49,.66),vec3(1.02,1.01,.95),uPaintDay);
  outgoingLight = diffuseColor.rgb * mix(paintShade,paintSun,sunlight);
`;

function modelMaterial(T,wind,roots=false,depth=false) {
  const mat=depth ? new T.MeshDepthMaterial({depthPacking:T.RGBADepthPacking,side:T.DoubleSide})
    : new T.MeshToonMaterial({vertexColors:true,side:T.DoubleSide});
  mat.name=roots?'Ceiba ilustrada':'Pintura de Borikén';
  mat.onBeforeCompile=shader=>{
    shader.uniforms.uBreezeTime=wind.uTime;
    shader.uniforms.uBreezeStrength=wind.uWindStrength;
    shader.vertexShader='attribute vec2 paintMotion; uniform float uBreezeTime, uBreezeStrength;\n'+shader.vertexShader.replace(
      '#include <begin_vertex>',`#include <begin_vertex>
      #ifdef USE_INSTANCING
        vec2 windPosition=instanceMatrix[3].xz + modelMatrix[3].xz;
        float breeze=sin(dot(windPosition,vec2(.17,.09))+uBreezeTime*1.8);
        transformed.xz += vec2(1.0,.31)*(.026*breeze+.014*sin(uBreezeTime*2.7+position.y*4.0))*paintMotion.x*uBreezeStrength;
        ${roots?'transformed.y += paintMotion.y * (dot(position.xz,instanceColor.xy)-instanceColor.z);':''}
      #endif`);
    if(!depth){
      if(roots)shader.vertexShader=shader.vertexShader.replace('#include <color_vertex>','vColor.xyz = color.xyz;');
      addPaintLighting(shader);
      shader.fragmentShader=shader.fragmentShader.replace('#include <opaque_fragment>',paintLight+'\n#include <opaque_fragment>');
    }
  };
  mat.customProgramCacheKey=()=> 'boriken-paint-'+Number(roots)+'-'+Number(depth);
  return mat;
}

function makeTraveler(T,mat,H,cast) {
  const body=new T.Group(), limbs=[], skin=0xbb7950,hair=0x302733,blue=0x259d9c,linen=0xffdb92,red=0xc55844;
  body.name='Caminante de Borikén';
  body.position.y=-H/2;
  body.scale.setScalar(H/1.73);
  function attach(parent,m,name) {
    const obj=new T.Mesh(m.finish(name),mat);obj.castShadow=cast;obj.receiveShadow=true;parent.add(obj);
    return obj;
  }
  const shell=new PaintedMesh(T);
  const shirt=[[.63,.222,.15,0x197d83],[.66,.229,.152,linen],[.683,.224,.149,blue],[.81,.178,.127,blue],[1.00,.166,.125,blue],[1.131,.205,.131,0x36a9a1],[1.17,.103,.083,linen]];
  shell.rings(14,shirt.length,(j,i,a)=>{const [y,w,d,c]=shirt[j];return [[w*Math.cos(a),y,d*Math.sin(a)],c]});
  shell.rings(14,3,(j,i,a)=>[[Math.cos(a)*(.191-j*.003),.822+j*.025+.018*Math.cos(a),Math.sin(a)*(.139-j*.002)],j===2?0xe69453:red]);
  shell.solid([0,1.187,0],[.082,.076,.073],skin);
  shell.solid([0,.635,.005],[.167,.115,.105],0x2e5262);
  // Woven cross-body strap and a little calabash pouch, visible from behind.
  for(const side of [-1,1]){
    const path=[[.141,1.151,.075*side],[.072,1.054,.132*side],[-.032,.968,.135*side],[-.158,.866,.10*side]];
    shell.tube(path,[.026,.028,.028,.023],0x934e35,6);
  }
  shell.solid([-.178,.826,.082],[.079,.095,.074],0xc98842,10,5);
  shell.solid([-.178,.853,.115],[.074,.051,.049],0xe1a455,10,5);
  attach(body,shell,'Túnica y alforja');

  const head=new T.Group();head.position.set(0,1.382,-.008);body.add(head);
  const face=new PaintedMesh(T);
  const profile=[[-.214,.045,.052],[-.179,.131,.114],[-.106,.202,.159],[-.016,.228,.174],[.103,.224,.18],[.192,.17,.144],[.222,.069,.071]];
  face.rings(20,profile.length,(j,i,a)=>{const [y,w,d]=profile[j];return [[w*Math.cos(a),y,d*Math.sin(a)],skin]});
  for(const s of [-1,1]){
    face.solid([s*.218,-.042,-.004],[.051,.067,.037],skin,10,6);
    face.solid([s*.111,-.025,-.155],[.070,.080,.039],0x382d32,12,7);
    face.solid([s*.111,-.031,-.164],[.064,.068,.037],0xffecd0,12,7);
    face.solid([s*.097,-.033,-.194],[.030,.054,.012],0x2a3735,10,6);
    face.solid([s*.096-.009,-.009,-.204],[.010,.014,.005],0xfff7da,8,4);
    face.tube([[s*.052,.063,-.169],[s*.115,.085,-.164],[s*.174,.064,-.124]],[.011,.017,.008],hair,6);
  }
  face.solid([0,-.076,-.177],[.037,.035,.028],0xc88b58,8,5);
  face.tube([[-.037,-.135,-.133],[0,-.142,-.143],[.040,-.131,-.133]],[.004,.006,.003],0x884c3e,5);
  const hairShape=[[.18,.05],[.243,.115],[.226,.212],[.151,.258],[.03,.273]];
  face.rings(20,hairShape.length,(j,i,a)=>{
    const [w,y]=hairShape[j],front=Math.max(0,-Math.sin(a));
    const fringe=j===0 ? -.197+.212*front-.075*(i%3===0) : 0;
    return [[Math.cos(a)*w,y+fringe,Math.sin(a)*w*.85+.012],j<2?hair:0x45313b];
  });
  for(let j=0;j<3;j++){
    const a=-2.42+j*.60;
    face.leaf([Math.cos(a)*.209,.117,Math.sin(a)*.185],a+.3,.024,-.14+j*.018,.058,[hair,0x412f37],.48,0);
  }
  face.solid([0,.175,.137],[.12,.095,.10],red,12,6);
  face.solid([-.014,.215,.207],[.14,.125,.113],0x392935,12,7);
  face.leaf([-.051,.173,.162],1.68,.123,-.12,.049,[red,0xe8784b],.23,0);
  attach(head,face,'Rostro y moño');

  for(const sign of [-1,1]){
    const leg=new T.Group();leg.position.set(sign*.098,.655,0);body.add(leg);
    let part=new PaintedMesh(T);
    part.solid([0,-.105,0],[.091,.147,.088],0x346477,10,6);
    part.solid([0,-.212,0],[.070,.091,.071],skin,9,5);
    attach(leg,part,'Calzón');
    const shin=new T.Group();shin.position.y=-.24;leg.add(shin);part=new PaintedMesh(T);
    part.solid([0,-.133,0],[.062,.162,.065],skin,9,6);
    part.solid([0,-.314,-.027],[.084,.095,.117],0x79503b,10,6);
    part.solid([0,-.359,-.054],[.093,.052,.137],0xa97042,10,5);
    part.solid([0,-.282,-.001],[.088,.032,.093],linen,10,4);
    attach(shin,part,'Botín');
    const arm=new T.Group();arm.position.set(sign*.198,1.075,0);arm.rotation.z=sign*.12;body.add(arm);
    part=new PaintedMesh(T);part.solid([0,-.075,0],[.085,.113,.085],blue,10,6);
    part.solid([0,-.20,0],[.058,.121,.064],skin,10,6);
    part.solid([0,-.292,-.009],[.061,.046,.064],linen,9,4);
    part.solid([0,-.365,-.021],[.067,.091,.065],skin,10,6);
    part.solid([-sign*.049,-.35,-.051],[.032,.052,.035],skin,8,4);
    attach(arm,part,'Brazo');limbs.push({leg,shin,arm,sign});
  }
  return {body,limbs,head};
}

export function createWindWakerArt(T,wind,ceiba,cast) {
  const material=modelMaterial(T,wind),rootMat=modelMaterial(T,wind,true);
  const depth=modelMaterial(T,wind,false,true),rootDepth=modelMaterial(T,wind,true,true);
  const geometry=new Map(),transform=new T.Object3D(),tint=new T.Color();
  function geometryFor(key,level=0) {
    const cacheKey=key+'/'+level;
    if(!geometry.has(cacheKey)){
      let geo;
      if(key.startsWith('ceiba-'))geo=treeGeometry(T,'ceiba',ceiba.source(Number(key.slice(6))),level);
      else if(TREE[key]||key==='cactus'||key.startsWith('palma_'))geo=treeGeometry(T,key,null,level);
      else geo=groundGeometry(T,key,level);
      geometry.set(cacheKey,geo);
    }
    return geometry.get(cacheKey);
  }
  // Precompute each pose once. Repartition the instances only when the camera
  // has travelled far enough to see a different set of plants.
  function batch(parent,key,items,setup,shadow,roots,origin,limits) {
    if(!items.length)return;
    const poses=new Float32Array(items.length*16),colors=new Float32Array(items.length*3);
    for(let i=0;i<items.length;i++){
      transform.rotation.set(0,0,0);tint.setRGB(1,1,1);setup(items[i],transform,tint);
      transform.updateMatrix();transform.matrix.toArray(poses,i*16);tint.toArray(colors,i*3);
    }
    const meshes=limits.map((limit,l)=>{
      const mesh=new T.InstancedMesh(geometryFor(key,l),roots?rootMat:material,items.length);
      mesh.instanceColor=new T.InstancedBufferAttribute(new Float32Array(items.length*3),3);
      mesh.name='Ilustrado · '+key;mesh.count=0;mesh.visible=false;
      mesh.customDepthMaterial=roots?rootDepth:depth;mesh.castShadow=shadow&&l===0;
      mesh.receiveShadow=true;parent.add(mesh);return mesh;
    });
    const lod=parent.userData.paintLOD??={x:Infinity,z:Infinity,batches:[]};
    lod.batches.push({origin,items,poses,colors,meshes,limits:limits.map(d=>d*d)});
  }
  function updateGroup(parent,camera,force=false) {
    const lod=parent?.userData.paintLOD;
    if(!lod||(!force&&Math.hypot(camera.x-lod.x,camera.z-lod.z)<7))return;
    lod.x=camera.x;lod.z=camera.z;
    for(const {origin,items,poses,colors,meshes,limits} of lod.batches){
      const cx=camera.x-origin.x,cz=camera.z-origin.z;
      for(const mesh of meshes)mesh.count=0;
      for(let i=0;i<items.length;i++){
        const a=items[i],d=(a.x-cx)**2+(a.z-cz)**2;
        const level=limits.findIndex(limit=>d<limit);
        if(level<0)continue;
        const mesh=meshes[level],index=mesh.count++;
        mesh.instanceMatrix.array.set(poses.subarray(i*16,i*16+16),index*16);
        mesh.instanceColor.array.set(colors.subarray(i*3,i*3+3),index*3);
      }
      for(const mesh of meshes){
        mesh.visible=mesh.count>0;
        if(mesh.visible){mesh.instanceMatrix.needsUpdate=true;mesh.instanceColor.needsUpdate=true;mesh.computeBoundingSphere()}
      }
    }
  }
  function trees(parent,items,palms,castShadow,worldOrigin,falling=false) {
    const bins=new Map();
    for(const a of [...items,...palms]){
      const species=a.species||(a.isPalm||a.pilotPalm?'palma_real':'tabonuco');
      const key=species==='ceiba'?'ceiba-'+ceiba.identity(a).variant:species;
      if(!bins.has(key))bins.set(key,[]);
      bins.get(key).push(a);
    }
    for(const [key,list] of bins){
      const roots=String(key).startsWith('ceiba-');
      batch(parent,key,list,(a,d,color)=>{
        const angle=a.angle??a.r??0;
        d.position.set(a.x,a.y,a.z);d.rotation.y=angle;d.scale.setScalar(a.h);
        if(roots){
          const id=ceiba.identity(a);
          const ground=ceiba.ground(falling?{...a,y:worldOrigin.y}:a,worldOrigin.x+a.x,worldOrigin.z+a.z,id);
          d.rotation.y+=id.turn;d.scale.set(a.h*id.sx,a.h,a.h*id.sz);
          const slope=ceiba.localSlope(ground,d.rotation.y,id.sx,id.sz,a.h);
          color.setRGB(slope.x,slope.z,slope.bury);
        }else{
          const variation=.95+.07*Math.sin(angle*3.7);
          d.scale.x*=.94+.09*Math.sin(angle*5.2);d.scale.z*=1.01+.08*Math.cos(angle*3.4);
          color.setRGB(variation,variation+(a.dry||0)*.03,variation*.96);
        }
      },castShadow,roots,worldOrigin,falling?[Infinity]:[cast?42:28,cast?115:76,Infinity]);
    }
  }
  function cover(parent,grasses,ferns,origin,agaves=[]) {
    const beds={grass:[],flowers:[],fern:ferns,agave:agaves};
    for(const g of grasses){
      // Flower colonies follow the same seeded clearings on every visit.
      beds[g.r2>.72&&g.canopy<.87&&g.dry<.56?'flowers':'grass'].push(g);
    }
    for(const [kind,items] of Object.entries(beds))batch(parent,kind,items,(g,d,color)=>{
      const canopy=g.canopy??.14,dry=g.dry??.72;
      const height=g.s*(.77+canopy*.83),spread=g.s*(1.16+canopy*.24);
      d.position.set(g.x,g.y,g.z);d.rotation.y=g.ang;d.scale.set(spread,height,spread);
      color.setRGB(1+dry*.25-canopy*.15,1-canopy*.13,.88+canopy*.17);
    },false,false,origin,[cast?32:23,cast?71:45]);
  }
  function falling(q) {
    const group=new T.Group();
    const tree={...q,x:0,y:0,z:0};
    trees(group,q.isPalm?[]:[tree],q.isPalm?[tree]:[],cast,{x:q.x,y:q.y,z:q.z},true);
    updateGroup(group,q,true);
    group.position.set(q.x,q.y,q.z);
    group.userData.illustratedFalling=true;
    return group;
  }
  return {trees,cover,falling,updateGroup,traveler:H=>makeTraveler(T,material,H,cast),
    props:{crown:[geometryFor('shrub'),material],rock:[geometryFor('rock'),material]},depth};
}

// The river and the sea share a drawing scale in metres. The swimmer's heading
// comes from displacement, so turning the camera never turns the wake.
export const paintedWaterGLSL = `
uniform vec2 uPaintHeading;
float inkHash(vec2 p){
  vec3 q=fract(vec3(p.xyx)*vec3(.1031,.11369,.13787));q+=dot(q,q.yzx+19.19);
  return fract((q.x+q.y)*q.z);
}
float inkStroke(float distanceToLine,float width){
  float aa=clamp(fwidth(distanceToLine),.002,width*1.8);
  return 1.-smoothstep(width-aa*.45,width+aa*.55,distanceToLine);
}
float foamCells(vec2 p,float time){
  vec2 warp=vec2(sin(p.y*1.12+time*.39)+.48*sin(p.x*1.61-p.y*.83),cos(p.x*1.27-time*.32));
  p+=warp*.25;
  vec2 cell=floor(p),local=fract(p);
  float a=8.,b=8.;
  for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){
    vec2 off=vec2(float(x),float(y));
    vec2 jitter=vec2(inkHash(cell+off),inkHash(cell+off+vec2(12.,7.)));
    vec2 v=off+.24+jitter*.52-local;float d=dot(v,v);
    b=min(b,max(a,d));a=min(a,d);
  }
  return inkStroke(sqrt(b)-sqrt(a),.022);
}
float waveMarks(vec2 p,vec2 flow,float time,float spacing){
  vec2 cell=floor(p/spacing),q=(fract(p/spacing)-.5);
  float seed=inkHash(cell);
  q-=(vec2(seed,inkHash(cell+vec2(8.,17.)))-.5)*.24;
  float age=fract(time*.22+seed*3.);
  q-=(age-.5)*.24*flow;
  float along=dot(q,flow),side=dot(q,vec2(-flow.y,flow.x));
  float width=.13+.09*seed;
  float taper=1.-smoothstep(width*.55,width,abs(side));
  float crest=inkStroke(abs(along-(.045-abs(side)*.32)),.010*taper+.001)*taper;
  return crest*smoothstep(.04,.24,age)*(1.-smoothstep(.70,.96,age))*step(.32,seed);
}
float swimmerInk(vec2 world,vec4 player,float time){
  vec2 rel=world-player.xy;
  if(player.w<.01||dot(rel,rel)>64.)return 0.;
  float behind=-dot(rel,uPaintHeading),side=abs(dot(rel,vec2(-uPaintHeading.y,uPaintHeading.x)));
  float speed=smoothstep(.22,1.65,player.z);
  float body=inkStroke(abs(length(rel*vec2(1.,.93))-.35),.055);
  float dist=length(rel),pulse=fract(time*.72);
  float ring=inkStroke(abs(dist-(.42+pulse*1.15)),.033)*(1.-pulse)*.65;
  float p=max(0.,behind),width=.27+.30*p+.023*sin(p*4.-time*2.);
  float wake=inkStroke(abs(side-width),mix(.09,.027,min(1.,p/5.)))*smoothstep(-.13,.26,behind)*(1.-smoothstep(3.8,6.,p));
  return clamp((body*.76+ring+wake*speed)*player.w,0.,1.);
}
vec4 paintedRiver(vec2 world,vec2 flow,float depth,float speed,float rapid,float edge,float day,float rain,float t,float dist,vec4 player){
  vec3 deep=mix(vec3(.012,.255,.40),vec3(.048,.22,.27),rain*.66);
  vec3 shelf=mix(vec3(.075,.53,.53),vec3(.18,.38,.29),rain*.58);
  float broad=.06*sin(world.x*.28+world.y*.19);
  vec3 base=mix(shelf,deep,smoothstep(.36,.93,depth+broad));
  float reach=1.-smoothstep(45.,175.,dist);
  float crest=waveMarks(world,flow,t*(.72+speed*.55),3.7)*(.42+rapid*.54)*reach;
  float lap=.11+.045*sin(dot(world,vec2(.53,.39))-t*1.4);
  float shore=inkStroke(abs(depth-lap),.030)*smoothstep(.69,.95,edge);
  float curl=foamCells(world/vec2(3.2,3.8)-flow*t*.14,t)*smoothstep(.43,.88,rapid)*.52*reach;
  float foam=max(max(crest,shore*.90),max(curl,swimmerInk(world,player,t)));
  base*=mix(vec3(.25,.34,.50),vec3(1.),day);
  vec3 white=mix(vec3(.34,.55,.65),vec3(.91,.99,.94),day);
  return vec4(mix(base,white,foam),smoothstep(.002,.06,depth)*mix(.82,.99,max(foam,smoothstep(.15,.85,depth))));
}
`;

export const paintedCloudsGLSL = `
float puff(vec2 q,vec2 center,vec2 radii){return length((q-center)/radii)-1.;}
vec3 cloudBank(vec3 d,float cells,float height,float scale,float time,float amount,float salt){
  float angle=atan(d.z,d.x)/6.2831853+.5;
  float u=angle*cells+time*.009+salt,cell=floor(u),seed=hash2(vec2(mod(cell,cells),salt));
  vec2 q=vec2(fract(u)-.5,(d.y-height-(seed-.5)*.13)/scale);
  float width=.82+seed*.23;
  q.x=(q.x+(seed-.5)*.072)/(width*(.87+.19*seed));
  if(seed>.62)q.x=-q.x;
  float shape=puff(q,vec2(-.17,-.015),vec2(.15,.22));
  shape=min(shape,puff(q,vec2(-.06,.085),vec2(.16,.36)));
  shape=min(shape,puff(q,vec2(.065,.155+.09*seed),vec2(.135,.39)));
  shape=min(shape,puff(q,vec2(.19,.005),vec2(.13,.26)));
  shape=min(shape,puff(q,vec2(.31,-.095),vec2(.095,.14)));
  shape=max(shape,-(q.y+.17+.027*cos(q.x*19.))/.12);
  float mask=(1.-smoothstep(-.015,.025,shape))*smoothstep(.06,.30,amount*.64+seed*.83-.17);
  float underside=1.-smoothstep(-.080,-.055,q.y+.025*sin(q.x*24.)+.083*max(0.,1.-abs(q.x+.11)*7.));
  return vec3(mask,underside,seed);
}
`;

// A fine patch for swells near the player joins the flat, distant sea at the same
// vertices. World-anchored waves remain stationary relative to the shoreline.
export function createPaintedSeaGeometry(T) {
  const steps=96,spacing=4,half=steps*spacing/2,horizon=20480;
  const xyz=[],triangles=[];
  function vertex(x,y){xyz.push(x,y,0);return xyz.length/3-1}
  for(let j=0;j<=steps;j++)for(let i=0;i<=steps;i++){
    const id=vertex(i*spacing-half,j*spacing-half);
    if(i&&j)triangles.push(id-steps-2,id-steps-1,id-1,id-1,id-steps-1,id);
  }
  const sides=[
    i=>[i,i*spacing-half,-half],i=>[i*(steps+1)+steps,half,i*spacing-half],
    i=>[steps*(steps+1)+steps-i,half-i*spacing,half],i=>[(steps-i)*(steps+1),-half,half-i*spacing]
  ];
  for(const side of sides){
    let innerLast,outerLast;
    for(let i=0;i<=steps;i++){
      const [inner,x,y]=side(i),outer=vertex(x*horizon/half,y*horizon/half);
      if(i)triangles.push(innerLast,outerLast,inner,inner,outerLast,outer);
      innerLast=inner;outerLast=outer;
    }
  }
  const g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(xyz,3));g.setIndex(triangles);g.computeBoundingSphere();
  return g;
}
