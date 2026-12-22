import * as THREE from 'three';
import {padDrillCenter,padLayers,drawPad,paintKiCadLayer,supportedPadShape} from './pcb-geometry.mjs';
import {drawGerber} from './gerber.js';
const TAU=Math.PI*2;
const pointKey=p=>p.map(n=>Math.round(n*10000)).join(',');
const equal=(a,b)=>pointKey(a)===pointKey(b);
const polygonArea=points=>points.reduce((sum,p,i)=>sum+p[0]*points[(i+1)%points.length][1]-p[1]*points[(i+1)%points.length][0],0)/2;
function contains(points,[x,y]){
  let inside=false;
  for(let i=0,j=points.length-1;i<points.length;j=i++){
    const [a,b]=points[i],[c,d]=points[j];
    if((b>y)!==(d>y)&&x<(c-a)*(y-b)/(d-b)+a)inside=!inside;
  }
  return inside;
}
function circle(center,radius,count=40){return Array.from({length:count},(_,i)=>[center[0]+radius*Math.cos(i*TAU/count),center[1]+radius*Math.sin(i*TAU/count)]);}
function capsule(center,width,height,angle=0){
  const radius=Math.min(width,height)/2,vertical=height>width,half=Math.max(width,height)/2-radius,points=[];
  for(let end=0;end<2;end++)for(let i=0;i<=20;i++){
    const t=(end?Math.PI/2:-Math.PI/2)+i*Math.PI/20;
    const longitudinal=(end?-half:half)+radius*Math.cos(t),transverse=radius*Math.sin(t);
    const x=vertical?transverse:longitudinal,y=vertical?longitudinal:transverse,c=Math.cos(angle),s=Math.sin(angle);
    points.push([center[0]+x*c-y*s,center[1]+x*s+y*c]);
  }
  return points;
}
function arcPoints(segment){
  if(segment.type!=='arc')return [segment.start.slice(0,2),segment.end.slice(0,2)];
  const [cx,cy]=segment.center,start=segment.start[2],sweep=segment.sweep*(segment.dir==='cw'?-1:1),steps=Math.max(4,Math.ceil(Math.abs(sweep)*32));
  return Array.from({length:steps+1},(_,i)=>[cx+segment.radius*Math.cos(start+sweep*i/steps),cy+segment.radius*Math.sin(start+sweep*i/steps)]);
}
function gerberPaths(layer){
  const paths=[];let offsets=[[0,0]],clear=false;
  for(const cmd of layer.commands){
    if(cmd.type==='repeat'){offsets=cmd.offsets.length?cmd.offsets:[[0,0]];continue;}
    if(cmd.type==='polarity'){clear=cmd.polarity==='clear';continue;}
    if(clear||!cmd.path)continue;
    for(const offset of offsets)for(const segment of cmd.path){
      const points=arcPoints(segment).map(([x,y])=>[(x+offset[0])*layer.scale,-(y+offset[1])*layer.scale]);
      paths.push(points);
    }
  }
  return paths;
}
export function closedContours(board){
  const paths=board.format==='gerber'?
    board.layers.filter(l=>l.layer==='Edge.Cuts'&&l.coordinatesVerified!==false).flatMap(gerberPaths):
    board.graphics.filter(g=>g.layer==='Edge.Cuts').map(g=>g.points);
  const used=new Set(),index=new Map(),closed=[];let incomplete=0;
  paths.forEach((path,i)=>{if(path.length<2)return;for(const p of [path[0],path.at(-1)]){const k=pointKey(p);if(!index.has(k))index.set(k,[]);index.get(k).push(i);}});
  for(let i=0;i<paths.length;i++){
    if(used.has(i)||paths[i].length<2)continue;
    let chain=paths[i].slice();used.add(i);
    while(!equal(chain[0],chain.at(-1))){
      const next=index.get(pointKey(chain.at(-1)))?.find(j=>!used.has(j));if(next===undefined)break;
      used.add(next);const path=paths[next];chain=chain.concat((equal(path[0],chain.at(-1))?path:path.slice().reverse()).slice(1));
    }
    if(chain.length>3&&equal(chain[0],chain.at(-1))&&Math.abs(polygonArea(chain))>1e-7)closed.push(chain.slice(0,-1));
    else incomplete++;
  }
  return {contours:closed,incomplete};
}
export function boardDrills(board){
  const holes=[],warnings=[];
  if(board.format==='kicad'){
    for(const c of board.components)for(const p of c.pads)if(p.drill>0){
      const center=padDrillCenter(p),height=p.drillHeight||p.drill;
      holes.push({center,points:capsule(center,p.drill,height,-p.angle*Math.PI/180),width:p.drill,height,plated:p.padType!=='np_thru_hole'});
    }
    for(const g of board.graphics)if(g.drill>0&&g.points.length===1)holes.push({center:g.points[0],points:circle(g.points[0],g.drill/2),width:g.drill,height:g.drill,plated:true});
  }else for(const layer of board.layers.filter(l=>['PTH','NPTH','Drill'].includes(l.layer))){
    if(layer.coordinatesVerified===false){warnings.push('Unverified drill coordinates excluded: '+layer.name);continue;}
    const tools=new Map();let offsets=[[0,0]],clear=false;
    for(const cmd of layer.commands){
      if(cmd.type==='shape'){tools.set(cmd.tool,cmd.shape);continue;}
      if(cmd.type==='repeat'){offsets=cmd.offsets.length?cmd.offsets:[[0,0]];continue;}
      if(cmd.type==='polarity'){clear=cmd.polarity==='clear';continue;}
      if(clear){warnings.push('Clear drill polarity requires manual verification.');continue;}
      if(cmd.type==='pad')for(const [dx,dy] of offsets){
        const shapes=tools.get(cmd.tool);
        if(shapes?.length!==1||shapes[0].type!=='circle'){warnings.push('Unsupported drill aperture omitted: '+layer.name);continue;}
        const shape=shapes[0],center=[(cmd.x+dx+(shape.cx||0))*layer.scale,-(cmd.y+dy+(shape.cy||0))*layer.scale],diameter=shape.r*2*layer.scale;
        holes.push({center,points:circle(center,diameter/2),width:diameter,height:diameter,plated:layer.layer==='PTH'});
      }
      if(cmd.type==='stroke'){
        if(cmd.path?.length!==1||cmd.path[0].type!=='line'){warnings.push('Complex routed drill omitted: '+layer.name);continue;}
        const s=cmd.path[0],w=cmd.width*layer.scale;
        for(const [dx,dy] of offsets){
          const a=[(s.start[0]+dx)*layer.scale,-(s.start[1]+dy)*layer.scale],b=[(s.end[0]+dx)*layer.scale,-(s.end[1]+dy)*layer.scale],center=[(a[0]+b[0])/2,(a[1]+b[1])/2],length=Math.hypot(b[0]-a[0],b[1]-a[1])+w;
          holes.push({center,points:capsule(center,length,w,Math.atan2(b[1]-a[1],b[0]-a[0])),width:length,height:w,plated:layer.layer==='PTH'});
        }
      }
    }
  }
  const unique=new Map();
  for(const hole of holes)if(hole.width>0&&hole.height>0){
    const key=hole.points.map(pointKey).sort().join('|');
    if(!unique.has(key))unique.set(key,hole);
  }
  return {holes:[...unique.values()],warnings:[...new Set(warnings)]};
}
function pathFrom(points,Shape=THREE.Path){
  const path=new Shape();points.forEach(([x,y],i)=>i?path.lineTo(x,-y):path.moveTo(x,-y));path.closePath();return path;
}
export function boardShapes(board){
  const {contours,incomplete}=closedContours(board),{holes,warnings}=boardDrills(board),shapes=[],cutDrills=[],records=contours.map(points=>({points,area:Math.abs(polygonArea(points))})).sort((a,b)=>b.area-a.area);
  records.forEach((record,i)=>{
    record.parent=records.slice(0,i).reverse().find(other=>contains(other.points,record.points[0]))||null;
    record.depth=record.parent?record.parent.depth+1:0;
    if(record.depth%2===0){record.shape=pathFrom(record.points,THREE.Shape);shapes.push(record.shape);}
    else record.parent.shape.holes.push(pathFrom(record.points));
  });
  if(holes.length>5000||contours.reduce((sum,c)=>sum+c.length,0)>150000)throw Error('PCB exceeds the 3D mesh complexity limit; use the 2D viewer.');
  let drillCount=0;
  for(const hole of holes){
    const parent=records.filter(r=>r.depth%2===0&&hole.points.every(p=>contains(r.points,p))).at(-1);
    if(!parent){warnings.push('Drill outside closed outline omitted from substrate mesh.');continue;}
    const intersectsCutout=records.some(r=>r.depth===parent.depth+1&&r.parent===parent&&
      (contains(r.points,hole.center)||hole.points.some(p=>contains(r.points,p))||r.points.some(p=>contains(hole.points,p))));
    if(intersectsCutout){warnings.push('Drill intersecting a board cutout omitted from substrate triangulation.');continue;}
    // Duplicate coincident drills or holes intersecting a routed cutout cannot be
    // triangulated as independent holes. Keep the already present physical void.
    const existing=(parent.drills||[]).filter(other=>Math.abs(other.center[0]-hole.center[0])<=(Math.max(other.width,other.height)+Math.max(hole.width,hole.height))/2&&Math.abs(other.center[1]-hole.center[1])<=(Math.max(other.width,other.height)+Math.max(hole.width,hole.height))/2);
    if(existing.some(h=>contains(h.points,hole.center)&&hole.points.every(p=>contains(h.points,p))))continue;
    if(existing.some(h=>h.points.some(p=>contains(hole.points,p))||hole.points.some(p=>contains(h.points,p)))){
      warnings.push('Overlapping drill apertures omitted from substrate mesh.');continue;
    }
    parent.drills=[...(parent.drills||[]),hole];parent.shape.holes.push(pathFrom(hole.points));cutDrills.push(hole);drillCount++;
  }
  if(incomplete)warnings.push(incomplete+' open outline chain(s) excluded from substrate mesh.');
  if(!shapes.length)warnings.push('Closed board outline unavailable; artwork shown without a substrate.');
  if(board.thickness==null)warnings.push('Board thickness unknown; substrate shown as a plane.');
  return {shapes,contours,drillCount,cutDrills,warnings:[...new Set(warnings)]};
}
function textureCanvas(frame){
  const canvas=document.createElement('canvas');canvas.width=frame.width;canvas.height=frame.height;
  const ctx=canvas.getContext('2d');ctx.setTransform(frame.scale,0,0,frame.scale,-frame.bounds[0]*frame.scale,-frame.bounds[1]*frame.scale);return {canvas,ctx};
}
function artLayer(ctx,board,kind,color){
  if(board.format==='gerber'){
    for(const layer of board.layers.filter(layer=>layer.layer===kind))drawGerber(ctx,layer,color);
  }else paintKiCadLayer(ctx,board,kind,color,'',0,true);
}
function maskOpenings(ctx,board,kind){
  artLayer(ctx,board,kind,'#000000');
  if(board.format==='kicad')for(const c of board.components)for(const p of c.pads){
    if(!padLayers(p,board).includes(kind)||!supportedPadShape(p))continue;
    const margin=p.solderMaskMargin??0, w=p.w+margin*2,h=p.h+margin*2;if(w<=0||h<=0)continue;
    ctx.fillStyle='#000000';const ratio=p.shape==='roundrect'?(Math.min(p.w,p.h)*p.roundrectRatio+margin)/Math.min(w,h):p.roundrectRatio;drawPad(ctx,{...p,w,h,roundrectRatio:ratio});
  }
}
function hasMask(board,kind){
  if(board.format==='gerber')return board.layers.some(l=>l.layer===kind);
  return board.declaredLayers?.includes(kind)||board.graphics.some(g=>g.layer===kind)||board.components.some(c=>c.pads.some(p=>padLayers(p,board).includes(kind)));
}
export function surfaceTextures(board,frame,hasSubstrate){
  const textures=[];
  for(const side of ['F','B']){
    const {canvas,ctx}=textureCanvas(frame);
    if(hasSubstrate){ctx.fillStyle='#c0a56c';ctx.fillRect(frame.bounds[0],frame.bounds[1],frame.width/frame.scale,frame.height/frame.scale);}
    artLayer(ctx,board,side+'.Cu','#c99a55');
    if(hasSubstrate&&hasMask(board,side+'.Mask')){
      const cover=textureCanvas(frame),openings=textureCanvas(frame);
      cover.ctx.fillStyle='#126448';cover.ctx.fillRect(frame.bounds[0],frame.bounds[1],frame.width/frame.scale,frame.height/frame.scale);
      maskOpenings(openings.ctx,board,side+'.Mask');
      cover.ctx.resetTransform();cover.ctx.globalCompositeOperation='destination-out';cover.ctx.drawImage(openings.canvas,0,0);
      ctx.save();ctx.resetTransform();ctx.globalAlpha=.96;ctx.drawImage(cover.canvas,0,0);ctx.restore();
    }
    artLayer(ctx,board,side+'.SilkS','#f0eee0');
    for(const label of board.silkText||[])if(label.layer===side+'.SilkS'){
      ctx.save();ctx.translate(...label.point);ctx.rotate(-label.angle*Math.PI/180);
      ctx.scale((label.mirror?-1:1)*label.size[0]/label.size[1],1);
      ctx.font=label.size[1]+'px monospace';ctx.textAlign=label.align;ctx.textBaseline='middle';ctx.fillStyle='#f0eee0';ctx.fillText(label.text,0,0);ctx.restore();
    }
    const texture=new THREE.CanvasTexture(canvas);
    texture.colorSpace=THREE.SRGBColorSpace;texture.anisotropy=4;textures.push(texture);
  }
  return textures;
}
function setUvs(geometry,frame){
  const pos=geometry.getAttribute('position'),uv=geometry.getAttribute('uv'),[x,y]=frame.bounds;
  for(let i=0;i<pos.count;i++)uv.setXY(i,(pos.getX(i)-x)*frame.scale/frame.width,(-pos.getY(i)-y)*-frame.scale/frame.height+1);
  uv.needsUpdate=true;
}
export function makeBoardScene(board){
  const group=new THREE.Group(),{shapes,warnings,drillCount,contours,cutDrills}=boardShapes(board),thickness=board.thickness??0;
  const real=shapes.length>0,box=board.bounds,bounds=[box[0]-.05,box[1]-.05,box[2]+.05,box[3]+.05],w=Math.max(.1,bounds[2]-bounds[0]),h=Math.max(.1,bounds[3]-bounds[1]),scale=Math.min(48,2048/Math.max(w,h)),frame={bounds,scale,width:Math.max(1,Math.ceil(w*scale)),height:Math.max(1,Math.ceil(h*scale))};
  const substrate=real?shapes:[pathFrom([[bounds[0],bounds[1]],[bounds[2],bounds[1]],[bounds[2],bounds[3]],[bounds[0],bounds[3]]],THREE.Shape)];
  if(real&&thickness>0){
    const core=new THREE.Mesh(new THREE.ExtrudeGeometry(shapes,{depth:thickness,bevelEnabled:false,curveSegments:24}),new THREE.MeshStandardMaterial({color:0xb79a65,roughness:.78,metalness:.04}));
    core.userData.boardSurface=true;group.add(core);
    const triangles=[];
    for(const hole of cutDrills.filter(h=>h.plated))for(let i=0;i<hole.points.length;i++){
      const a=hole.points[i],b=hole.points[(i+1)%hole.points.length];
      triangles.push(a[0],-a[1],0,b[0],-b[1],0,b[0],-b[1],thickness,a[0],-a[1],0,b[0],-b[1],thickness,a[0],-a[1],thickness);
    }
    if(triangles.length){const geometry=new THREE.BufferGeometry();geometry.setAttribute('position',new THREE.Float32BufferAttribute(triangles,3));geometry.computeVertexNormals();group.add(new THREE.Mesh(geometry,new THREE.MeshStandardMaterial({color:0xc99b50,metalness:.55,roughness:.38,side:THREE.DoubleSide})));}

  }
  const textures=surfaceTextures(board,frame,real),surfaces=[];
  for(const [i,side] of [THREE.FrontSide,THREE.BackSide].entries()){
    const geometry=new THREE.ShapeGeometry(substrate,24);setUvs(geometry,frame);
    const surface=new THREE.Mesh(geometry,new THREE.MeshStandardMaterial({map:textures[i],side,roughness:.52,metalness:.12,transparent:!real,alphaTest:real?0:.03,polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-1}));
    surface.position.z=i===0?thickness:0;surface.userData.boardSurface=true;group.add(surface);surfaces.push(surface);
  }
  if(board.silkText?.length)warnings.push('Source silkscreen text uses a preview font.');
  if(board.format==='kicad'&&board.components.some(c=>c.pads.some(p=>!supportedPadShape(p))))warnings.push('Unsupported pad outlines omitted from plotted surfaces.');
  if(board.format==='kicad'&&board.components.some(c=>c.pads.some(p=>p.solderMaskMargin==null&&p.layers?.some(l=>l.endsWith('.Mask')))))warnings.push('Undeclared solder-mask margins use nominal pad openings.');
  return {group,thickness,surfaces,warnings,drillCount,outlineCount:contours.length};
}
function padOutline(p){
  if(!supportedPadShape(p)||p.padType==='np_thru_hole')return null;
  const c=Math.cos(-p.angle*Math.PI/180),s=Math.sin(-p.angle*Math.PI/180),transform=([x,y])=>[p.x+x*c-y*s,p.y+x*s+y*c];
  if(p.shape==='circle'||p.shape==='oval')return capsule([p.x,p.y],p.w,p.h,-p.angle*Math.PI/180);
  if(p.shape==='roundrect'){
    const r=Math.min(p.w,p.h)*p.roundrectRatio,w=p.w/2,h=p.h/2,pts=[];
    for(const [x,y,start] of [[w-r,h-r,0],[-w+r,h-r,90],[-w+r,-h+r,180],[w-r,-h+r,270]])for(let i=0;i<=8;i++){const a=(start+i*90/8)*Math.PI/180;pts.push(transform([x+r*Math.cos(a),y+r*Math.sin(a)]));}
    return pts;
  }
  return [[-p.w/2,-p.h/2],[p.w/2,-p.h/2],[p.w/2,p.h/2],[-p.w/2,p.h/2]].map(transform);
}
export function addPadPicking(group,board,thickness){
  const picks=[],outlines=[];
  for(const c of board.components)for(const p of c.pads){
    const points=padOutline(p);if(!points)continue;
    for(const side of ['F.Cu','B.Cu'])if(padLayers(p,board).includes(side)){
      const z=side==='F.Cu'?thickness+.003:-.003;
      const mesh=new THREE.Mesh(new THREE.ShapeGeometry(pathFrom(points,THREE.Shape)),new THREE.MeshBasicMaterial({transparent:true,opacity:0,depthWrite:false,side:THREE.DoubleSide}));
      mesh.position.z=z;mesh.userData.ref=c.ref;group.add(mesh);picks.push(mesh);
      const line=new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(points.map(([x,y])=>new THREE.Vector3(x,-y,z))),new THREE.LineBasicMaterial({color:0xffbf47,depthTest:true}));
      line.userData.ref=c.ref;line.visible=false;group.add(line);outlines.push(line);
    }
  }
  return {picks,outlines};
}
