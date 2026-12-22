import { drawGerber } from './gerber';
import { paintKiCadLayer, supportedPadShape, padLayers } from './pcb-geometry.mjs';
import { transformedBounds, unionBounds } from './viewer-geometry.mjs';

const MAX_DIMENSION=2048;
function canvas(width,height) {
  const result=document.createElement('canvas');
  result.width=width;
  result.height=height;
  return result;
}
function mask(board,layer,alignment,frame) {
  const target=canvas(frame.width,frame.height);
  const ctx=target.getContext('2d',{willReadFrequently:true});
  ctx.setTransform(frame.scale,0,0,frame.scale,-frame.bounds[0]*frame.scale,-frame.bounds[1]*frame.scale);
  ctx.translate(alignment.x,alignment.y);
  ctx.rotate(alignment.angle*Math.PI/180);
  if(board.format==='gerber') {
    if(layer) drawGerber(ctx,layer,'#ffffff');
  } else paintKiCadLayer(ctx,board,layer,'#ffffff','',0,true);
  return ctx.getImageData(0,0,frame.width,frame.height).data;
}

// Compare filled geometry on one common, bounded physical grid. The result is
// independent of viewport zoom, theme and appearance preferences.
export function geometryDifference(older,newer,olderLayer,newerLayer,alignment) {
  if([olderLayer,newerLayer].some(layer=>layer?.coordinatesVerified===false)) throw Error('Unverified drill coordinates cannot be compared.');
  const merged=unionBounds(transformedBounds(older.bounds,alignment),newer.bounds);
  const bounds=[merged[0]-.1,merged[1]-.1,merged[2]+.1,merged[3]+.1];
  const w=bounds[2]-bounds[0],h=bounds[3]-bounds[1];
  const scale=Math.min(40,MAX_DIMENSION/Math.max(w,h));
  const frame={bounds,scale,width:Math.max(1,Math.ceil(w*scale)),height:Math.max(1,Math.ceil(h*scale))};
  const a=mask(older,olderLayer,alignment,frame), b=mask(newer,newerLayer,{x:0,y:0,angle:0},frame);
  const target=canvas(frame.width,frame.height),ctx=target.getContext('2d'),image=ctx.createImageData(frame.width,frame.height);
  let removed=0,added=0,common=0;
  const tiles=new Map(),tileSize=Math.max(1,Math.ceil(Math.max(frame.width,frame.height)/16));
  for(let i=0;i<a.length;i+=4) {
    const old=a[i+3]>=128,next=b[i+3]>=128;
    if(old===next) {if(old) common++;continue;}
    if(old) removed++; else added++;
    image.data.set(old?[244,97,103,255]:[50,219,148,255],i);
    const x=(i/4)%frame.width,y=Math.floor(i/4/frame.width);
    const key=Math.floor(x/tileSize)+':'+Math.floor(y/tileSize);
    const tile=tiles.get(key)||{x:0,y:0,count:0};
    tile.x+=x+.5; tile.y+=y+.5; tile.count++;
    tiles.set(key,tile);
  }
  ctx.putImageData(image,0,0);
  const regions=[...tiles.values()].map(tile=>[bounds[0]+tile.x/tile.count/scale,bounds[1]+tile.y/tile.count/scale]);
  const omitted=(board,kind)=>board.format==='kicad'&&/\.Cu$/.test(kind)?board.components.flatMap(c=>c.pads).filter(p=>p.padType!=='np_thru_hole'&&padLayers(p,board).includes(kind)&&!supportedPadShape(p)).length:0;
  return {...frame,canvas:target,removed,added,common,regions,pitch:1/scale,omittedOlder:omitted(older,olderLayer),omittedNewer:omitted(newer,newerLayer)};
}
