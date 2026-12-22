// Strict, bounded ODB++ feature subset based on the Siemens ODB++Design format specification.
// https://odbplusplus.com/design/odb-design-format-specification/
import {bounds} from './kicad.mjs';
const text=bytes=>new TextDecoder().decode(bytes);
const coord=value=>{const n=Number(value);if(!Number.isFinite(n)||Math.abs(n)>100000)throw Error('Invalid ODB++ coordinate.');return n;};
export const odbEntry=name=>/(?:^|\/)matrix\/matrix$|(?:^|\/)steps\/[^/]+\/layers\/[^/]+\/features$/i.test(name);
function matrix(source){
  return [...source.matchAll(/LAYER\s*\{([^}]+)\}/gi)].map(m=>Object.fromEntries(m[1].split(/\r?\n/).map(line=>line.trim().match(/^([A-Z_]+)\s*=\s*(.*)$/)).filter(Boolean).map(([,key,value])=>[key,value.trim()])));
}
function kind(row,copper){
  const name=row.NAME.toLowerCase(),type=row.TYPE;
  if(['SIGNAL','POWER_GROUND','MIXED'].includes(type)){const i=copper.indexOf(row);return i===0?'F.Cu':i===copper.length-1?'B.Cu':'In'+i+'.Cu';}
  if(type==='DRILL')return 'Drill';
  if(type==='ROUT')return 'Unknown';
  const side=/bot|bottom/.test(name)?'B':/top/.test(name)?'F':null;
  return side&&({SOLDER_MASK:'Mask',SOLDER_PASTE:'Paste',SILK_SCREEN:'SilkS'}[type])?side+'.'+({SOLDER_MASK:'Mask',SOLDER_PASTE:'Paste',SILK_SCREEN:'SilkS'}[type]):'Unknown';
}
const segment=(start,end)=>({type:'line',start,end});
function parseFeatures(source,name,layer){
  const units=source.match(/^UNITS\s*=\s*(MM|INCH)\s*$/mi)?.[1]?.toUpperCase();
  if(!units)throw Error(name+' must declare ODB++ units.');
  const scale=units==='MM'?1:25.4,symbols=new Map(),commands=[],points=[],warnings=new Set();
  let surface=null,count=0,unknown=0;
  const include=(p,r=0)=>points.push([(p[0]-r)*scale,-(p[1]+r)*scale],[(p[0]+r)*scale,-(p[1]-r)*scale]);
  const polarity=p=>{if(!['P','N'].includes(p))throw Error('Invalid ODB++ polarity.');commands.push({type:'polarity',polarity:p==='P'?'dark':'clear'});};
  for(const line of source.split(/\r?\n/)){
    const raw=line.trim().split(';',1)[0].trim();if(!raw||/^[#@&]/.test(raw)||/^(UNITS|ID|F)(?:=|\s)/.test(raw))continue;
    const f=raw.split(/\s+/),tag=f[0];
    if(tag.startsWith('$')){
      const match=f[1]?.match(/^r(\d+(?:\.\d+)?)$/i),rect=f[1]?.match(/^rect(\d+(?:\.\d+)?)x(\d+(?:\.\d+)?)$/i);
      const unit=f[2]==='M'?.001/scale:f[2]==='I'?.0254/scale:.001;
      if(match)symbols.set(tag.slice(1),{type:'circle',cx:0,cy:0,r:coord(match[1])*unit/2});
      else if(rect)symbols.set(tag.slice(1),{type:'rect',cx:0,cy:0,width:coord(rect[1])*unit,height:coord(rect[2])*unit});
      continue;
    }
    if(++count>250000||commands.length>250000)throw Error('ODB++ feature limit exceeded.');
    if(tag==='S'){surface={polarity:f[1],paths:[],current:null,invalid:false};continue;}
    if(surface){
      if(tag==='OB'){surface.current=[coord(f[1]),coord(f[2])];surface.start=surface.current;}
      else if(tag==='OS'&&surface.current){const next=[coord(f[1]),coord(f[2])];surface.paths.push(segment(surface.current,next));surface.current=next;}
      else if(tag==='OE'&&surface.current){surface.paths.push(segment(surface.current,surface.start));surface.current=null;}
      else if(tag==='SE'){if(!surface.invalid&&surface.paths.length){polarity(surface.polarity);commands.push({type:'fill',path:surface.paths});for(const p of surface.paths){include(p.start);include(p.end);}}else unknown++;surface=null;}
      else surface.invalid=true;
      continue;
    }
    if(tag==='L'){
      const shape=symbols.get(f[5]);if(shape?.type!=='circle'){unknown++;continue;}
      const a=[coord(f[1]),coord(f[2])],b=[coord(f[3]),coord(f[4])];polarity(f[6]);commands.push({type:'stroke',width:shape.r*2,path:[segment(a,b)]});include(a,shape.r);include(b,shape.r);
    }else if(tag==='P'){
      let shape=symbols.get(f[3]);if(!shape||!/^\d+$/.test(f[6]||'')){unknown++;continue;}
      const orientation=Number(f[6]),angle=orientation>=8?coord(f[7]||0):orientation%4*90;
      if(orientation>9||(shape.type==='rect'&&angle%90!==0)){unknown++;continue;}
      if(shape.type==='rect'&&angle%360){
        const c=Math.cos(angle*Math.PI/180),s=Math.sin(angle*Math.PI/180),w=shape.width/2,h=shape.height/2;
        shape={type:'poly',points:[[-w,-h],[w,-h],[w,h],[-w,h]].map(([x,y])=>[x*c-y*s,x*s+y*c])};
      }
      const p=[coord(f[1]),coord(f[2])],tool='odb-'+count;polarity(f[4]);commands.push({type:'shape',tool,shape:[shape]},{type:'pad',tool,x:p[0],y:p[1]});
      if(shape.type==='circle')include(p,shape.r);else if(shape.type==='rect'){include([p[0]-shape.width/2,p[1]-shape.height/2]);include([p[0]+shape.width/2,p[1]+shape.height/2]);}else for(const q of shape.points)include([p[0]+q[0],p[1]+q[1]]);
    }else if(tag==='A'){
      const shape=symbols.get(f[7]);if(shape?.type!=='circle'){unknown++;continue;}
      const a=[coord(f[1]),coord(f[2])],b=[coord(f[3]),coord(f[4])],center=[coord(f[5]),coord(f[6])],start=Math.atan2(a[1]-center[1],a[0]-center[0]),end=Math.atan2(b[1]-center[1],b[0]-center[0]),radius=Math.hypot(a[0]-center[0],a[1]-center[1]),cw=f[10]==='Y',tau=2*Math.PI;
      if(!['Y','N'].includes(f[10])||Math.abs(Math.hypot(b[0]-center[0],b[1]-center[1])-radius)>.0001){unknown++;continue;}
      const sweep=(cw?(start-end+tau)%tau:(end-start+tau)%tau)||tau;
      polarity(f[8]);commands.push({type:'stroke',width:shape.r*2,path:[{type:'arc',start:[...a,start],end:b,center,radius,sweep,dir:cw?'cw':'ccw'}]});include(a,shape.r);include(b,shape.r);
      for(const angle of [0,Math.PI/2,Math.PI,Math.PI*1.5])if((cw?(start-angle+tau)%tau:(angle-start+tau)%tau)<=sweep)include([center[0]+radius*Math.cos(angle),center[1]+radius*Math.sin(angle)],shape.r);
    }else unknown++;
  }
  if(surface)throw Error('Incomplete ODB++ surface.');
  if(!points.length)return null;
  if(unknown)warnings.add(unknown+' unsupported ODB++ feature record(s) omitted; geometry comparison and measurement unavailable.');
  return {name,layer,scale,commands,bounds:bounds(points),coordinatesVerified:unknown===0,warnings:[...warnings]};
}
export function parseOdbArchive(name,entries){
  const matrixEntry=entries.find(([path])=>/(?:^|\/)matrix\/matrix$/i.test(path));
  if(!matrixEntry)return null;
  const rows=matrix(text(matrixEntry[1])).filter(row=>row.NAME);
  const copper=rows.filter(row=>['SIGNAL','POWER_GROUND','MIXED'].includes(row.TYPE)).sort((a,b)=>Number(a.ROW)-Number(b.ROW));
  const features=entries.filter(([path])=>/(?:^|\/)steps\/[^/]+\/layers\/[^/]+\/features$/i.test(path));
  const steps=new Set(features.map(([path])=>path.match(/steps\/([^/]+)\/layers\//i)[1]));
  if(steps.size!==1)throw Error('ODB++ preview requires a single step; panel and repeat structures are unsupported.');
  const layers=[],warnings=[];
  for(const [path,bytes] of features){
    const layerName=path.split('/').at(-2),row=rows.find(r=>r.NAME.toLowerCase()===layerName.toLowerCase());
    if(!row||row.POLARITY==='NEGATIVE'){warnings.push(layerName+': unknown or negative matrix layer omitted.');continue;}
    const parsed=parseFeatures(text(bytes),layerName,kind(row,copper));
    if(parsed)layers.push({...parsed,sourceName:name});
    else warnings.push(layerName+': no supported features.');
  }
  if(!layers.length)throw Error('ODB++ archive contains no supported feature geometry.');
  if(warnings.length)for(const layer of layers)layer.coordinatesVerified=false;
  return {name,format:'gerber',components:[],graphics:[],layers,bounds:bounds(layers.flatMap(l=>[l.bounds.slice(0,2),l.bounds.slice(2)])),warnings:[...warnings,...layers.flatMap(l=>l.warnings)],sourceFormat:'odb++'};
}
