import { transformPoint } from './viewer-geometry.mjs';
import { drillLayer, isCopper } from './viewer-layers.mjs';

export function padDrillCenter(pad) {
  const [x,y]=transformPoint(pad.drillOffset || [0,0],{angle:-pad.angle});
  return [pad.x+x,pad.y+y];
}

export function padLayers(pad, board) {
  return [...new Set(pad.layers.flatMap(layer => layer==='*.Cu' ? board.copperLayers || ['F.Cu','B.Cu'] :
    layer==='*.Mask' ? ['F.Mask','B.Mask'] : layer==='*.Paste' ? ['F.Paste','B.Paste'] : [layer]))];
}

export function drawPad(ctx,pad,drill=false) {
  ctx.save();
  ctx.translate(pad.x,pad.y);
  ctx.rotate(-pad.angle*Math.PI/180);
  ctx.beginPath();
  if(drill) ctx.ellipse(...(pad.drillOffset||[0,0]),pad.drill/2,(pad.drillHeight||pad.drill)/2,0,0,Math.PI*2);
  else if(pad.shape==='circle'||pad.shape==='oval') {
    const radius=Math.min(pad.w,pad.h)/2;
    ctx.roundRect(-pad.w/2,-pad.h/2,pad.w,pad.h,radius);
  } else ctx.roundRect(-pad.w/2,-pad.h/2,pad.w,pad.h,pad.shape==='roundrect'?Math.min(pad.w,pad.h)*Math.max(0,Math.min(.5,pad.roundrectRatio??.2)):0);
  ctx.fill();
  ctx.restore();
}

export function supportedPadShape(pad) {
  return ['circle','oval','rect'].includes(pad.shape)||(pad.shape==='roundrect'&&Number.isFinite(pad.roundrectRatio));
}

export function paintKiCadLayer(ctx,board,kind,color,net='',minimumWidth=0,comparison=false) {
  ctx.lineCap='round';
  ctx.lineJoin='round';
  for(const graphic of board.graphics) {
    const drill=kind==='PTH'&&graphic.drill>0;
    const show=graphic.layer===kind || (graphic.layer==='*.Cu'&&(graphic.layers||board.copperLayers||[]).includes(kind));
    if(!drill&&!show) continue;
    ctx.fillStyle=ctx.strokeStyle=net&&graphic.net===net&&isCopper(kind)?'#fff18a':color;
    ctx.beginPath();
    if(graphic.points.length===1) {
      ctx.arc(...graphic.points[0],(drill?graphic.drill:graphic.width)/2,0,Math.PI*2);
      ctx.fill();
    } else {
      graphic.points.forEach(([x,y],i)=>i?ctx.lineTo(x,y):ctx.moveTo(x,y));
      if(graphic.fill) ctx.fill();
      else {const width=Math.max(minimumWidth,graphic.width);if(width>0){ctx.lineWidth=width;ctx.stroke();}}
    }
  }
  for(const component of board.components) for(const pad of component.pads) {
    const drill=pad.drill>0&&drillLayer(pad)===kind;
    if(!drill&&(pad.padType==='np_thru_hole'||!padLayers(pad,board).includes(kind)||!isCopper(kind))) continue;
    if(comparison&&!drill&&!supportedPadShape(pad)) continue;
    ctx.fillStyle=net&&pad.net===net&&isCopper(kind)?'#fff18a':color;
    drawPad(ctx,pad,drill);
  }
}

export function drillCenters(board) {
  if(!board) return [];
  if(board.format==='gerber') {
    const holes=[];
    for(const layer of board.layers) {
      if(!['PTH','NPTH','Drill'].includes(layer.layer)||layer.coordinatesVerified===false) continue;
      let offsets=[[0,0]], clear=false;
      for(const cmd of layer.commands) {
        if(cmd.type==='repeat') offsets=cmd.offsets.length?cmd.offsets:[[0,0]];
        else if(cmd.type==='polarity') clear=cmd.polarity==='clear';
        else if(cmd.type==='pad'&&!clear) for(const [dx,dy] of offsets) {
          const point=[(cmd.x+dx)*layer.scale,-(cmd.y+dy)*layer.scale];
          holes.push({point,kind:layer.layer,label:layer.name+' · '+point.map(n=>n.toFixed(3)).join(', ')});
        }
      }
    }
    return holes;
  }
  const holes=board.components.flatMap(c=>c.pads.filter(p=>p.drill>0).map(p=>({point:padDrillCenter(p),kind:drillLayer(p),label:c.ref+' pin '+(p.pin||'—')+' · '+padDrillCenter(p).map(n=>n.toFixed(3)).join(', ')})));
  for(const g of board.graphics) if(g.drill>0&&g.points.length===1) holes.push({point:g.points[0],kind:'PTH',label:'Via · '+g.points[0].map(n=>n.toFixed(3)).join(', ')});
  return holes;
}

export function snapPoint(point,candidates,tolerance) {
  let best=null, distance=tolerance;
  for(const candidate of candidates) {
    const d=Math.hypot(point[0]-candidate.point[0],point[1]-candidate.point[1]);
    if(d<=distance) {best=candidate; distance=d;}
  }
  return best;
}

export function snapCandidates(board,toggles={},layerId) {
  if(!board) return [];
  if(board.format==='gerber') return drillCenters({...board,layers:board.layers.filter((layer,index)=>layerId?layerId(layer,index):true)});
  const points=drillCenters(board).filter(hole=>toggles[hole.kind]!==false);
  for(const c of board.components) for(const pad of c.pads) {
    if(padLayers(pad,board).some(l=>isCopper(l)&&toggles[l]!==false)) points.push({point:[pad.x,pad.y],label:c.ref+' pad '+(pad.pin||'—')});
  }
  return points;
}

export function hasLayerGeometry(board,kind) {
  if(!board||board.format!=='kicad') return false;
  if(board.graphics.some(g=>g.layer===kind||(g.layer==='*.Cu'&&(g.layers||board.copperLayers||[]).includes(kind))||(kind==='PTH'&&g.drill>0))) return true;
  return board.components.some(c=>c.pads.some(p=>(p.drill>0&&drillLayer(p)===kind)||
    (isCopper(kind)&&p.padType!=='np_thru_hole'&&padLayers(p,board).includes(kind))));
}
