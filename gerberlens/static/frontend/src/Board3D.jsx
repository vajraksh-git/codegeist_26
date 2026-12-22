import React,{useEffect,useMemo,useRef,useState} from 'react';
import {paintKiCadLayer} from './pcb-geometry.mjs';
import {layerColor} from './viewer-layers.mjs';

const initial={yaw:-.5,pitch:.85,zoom:1,x:0,y:0};
function projection(board,size,view) {
  const [x,y,u,v]=board.bounds, cx=(x+u)/2,cy=(y+v)/2;
  const scale=Math.min(size.width,size.height)*.8/Math.max(u-x,v-y,1)*view.zoom;
  const c=Math.cos(view.yaw),s=Math.sin(view.yaw),p=Math.cos(view.pitch),q=Math.sin(view.pitch);
  return ([x,y,z=0])=>[size.width/2+view.x+((x-cx)*c-(y-cy)*s)*scale,
    size.height/2+view.y+(((x-cx)*s+(y-cy)*c)*p-z*q)*scale,
    ((x-cx)*s+(y-cy)*c)*q+z*p];
}
function polygon(ctx,points,fill,stroke) {
  if(!points.length)return;
  ctx.beginPath();points.forEach(([x,y],i)=>i?ctx.lineTo(x,y):ctx.moveTo(x,y));ctx.closePath();
  if(fill){ctx.fillStyle=fill;ctx.fill();}if(stroke){ctx.strokeStyle=stroke;ctx.stroke();}
}
function outlineChains(board) {
  const remaining=board.graphics.filter(g=>g.layer==='Edge.Cuts').map(g=>[...g.points]);
  const equal=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1])<.0001;
  const chains=[];
  while(remaining.length){
    let chain=remaining.pop();
    while(!equal(chain[0],chain.at(-1))){
      const index=remaining.findIndex(p=>equal(p[0],chain.at(-1))||equal(p.at(-1),chain.at(-1)));
      if(index<0)break;
      const next=remaining.splice(index,1)[0];
      chain=chain.concat((equal(next[0],chain.at(-1))?next:next.reverse()).slice(1));
    }
    if(chain.length>2&&equal(chain[0],chain.at(-1)))chains.push(chain);
  }
  return chains;
}
function partBounds(component){
  if(!component.pads.length)return null;
  const xs=component.pads.flatMap(p=>[p.x-p.w/2,p.x+p.w/2]),ys=component.pads.flatMap(p=>[p.y-p.h/2,p.y+p.h/2]);
  return [Math.min(...xs),Math.min(...ys),Math.max(...xs),Math.max(...ys)];
}
export default function Board3D({board,selected,onSelect}){
  const canvas=useRef(null),drag=useRef(null),hits=useRef([]);
  const [view,setView]=useState(initial),[size,setSize]=useState(null);
  const chains=useMemo(()=>outlineChains(board),[board]);
  useEffect(()=>{const el=canvas.current;const observer=new ResizeObserver(()=>setSize({width:el.clientWidth,height:el.clientHeight}));observer.observe(el);return()=>observer.disconnect();},[]);
  useEffect(()=>{
    if(!size?.width||!size?.height)return;
    const el=canvas.current,dpr=Math.min(devicePixelRatio||1,2);
    el.width=Math.round(size.width*dpr);el.height=Math.round(size.height*dpr);
    const ctx=el.getContext('2d');ctx.setTransform(dpr,0,0,dpr,0,0);ctx.fillStyle='#111923';ctx.fillRect(0,0,size.width,size.height);
    const project=projection(board,size,view),thickness=board.thickness??0,top=view.pitch>=0, z=top?thickness:0;
    if(thickness)for(const chain of chains)for(let i=1;i<chain.length;i++){
      const a=chain[i-1],b=chain[i];polygon(ctx,[project([...a,0]),project([...b,0]),project([...b,thickness]),project([...a,thickness])],'#244c42','#425949');
    }
    if(chains.length){
      ctx.beginPath();for(const chain of chains){chain.forEach((p,i)=>{const [x,y]=project([...p,z]);i?ctx.lineTo(x,y):ctx.moveTo(x,y)});ctx.closePath();}ctx.fillStyle='#28634f';ctx.fill('evenodd');
    }
    const origin=project([0,0,z]),px=project([1,0,z]),py=project([0,1,z]);
    ctx.save();ctx.transform(px[0]-origin[0],px[1]-origin[1],py[0]-origin[0],py[1]-origin[1],origin[0],origin[1]);
    for(const kind of [top?'F.Cu':'B.Cu',top?'F.SilkS':'B.SilkS','Edge.Cuts','PTH','NPTH'])paintKiCadLayer(ctx,board,kind,layerColor(kind));
    ctx.restore();
    hits.current=[];
    const parts=board.components.filter(c=>top?c.layer!=='B.Cu':c.layer==='B.Cu').map(c=>({c,box:partBounds(c)})).filter(p=>p.box).sort((a,b)=>project([a.c.x,a.c.y,z])[2]-project([b.c.x,b.c.y,z])[2]);
    for(const {c,box:[x,y,u,v]} of parts){
      const height=Math.max(.45,Math.min(2.5,Math.min(u-x,v-y)*.4))*(top?1:-1),base=[[x,y],[u,y],[u,v],[x,v]];
      const lower=base.map(p=>project([...p,z])),upper=base.map(p=>project([...p,z+height]));
      for(let i=0;i<4;i++)polygon(ctx,[lower[i],lower[(i+1)%4],upper[(i+1)%4],upper[i]],'#34414c','#64748b');
      polygon(ctx,upper,c.ref===selected?'#d68f35':'#8494a2',c.ref===selected?'#fff4bb':'#a6b4bf');
      const center=project([c.x,c.y,z+height]);ctx.fillStyle='#f8fafc';ctx.font='10px system-ui';ctx.textAlign='center';ctx.fillText(c.ref,center[0],center[1]);hits.current.push({ref:c.ref,center,points:upper});
    }
  },[board,view,size,selected,chains]);
  useEffect(()=>{const el=canvas.current;const wheel=e=>{e.preventDefault();setView(v=>({...v,zoom:Math.max(.3,Math.min(12,v.zoom*Math.exp(-e.deltaY*.001)))}));};el.addEventListener('wheel',wheel,{passive:false});return()=>el.removeEventListener('wheel',wheel);},[]);
  return <div className="board-shell"><div className="viewer-controls"><button onClick={()=>setView(initial)}>Fit / reset</button><button onClick={()=>setView(v=>({...v,pitch:-v.pitch}))}>Flip board</button><button onClick={()=>setView(v=>({...v,zoom:Math.min(12,v.zoom*1.25)}))}>Zoom in</button><button onClick={()=>setView(v=>({...v,zoom:Math.max(.3,v.zoom*.8)}))}>Zoom out</button></div>
    <div className="stage"><canvas ref={canvas} aria-label="Interactive 3D PCB" onPointerDown={e=>{e.currentTarget.setPointerCapture(e.pointerId);drag.current={x:e.clientX,y:e.clientY,view,pan:e.shiftKey||e.button===1};}} onPointerMove={e=>{const d=drag.current;if(!d)return;const x=e.clientX-d.x,y=e.clientY-d.y;setView(d.pan?{...d.view,x:d.view.x+x,y:d.view.y+y}:{...d.view,yaw:d.view.yaw+x*.01,pitch:Math.max(-1.48,Math.min(1.48,d.view.pitch+y*.01))});}} onPointerUp={e=>{const d=drag.current;drag.current=null;if(!d||Math.hypot(e.clientX-d.x,e.clientY-d.y)>4)return;const r=e.currentTarget.getBoundingClientRect(),x=e.clientX-r.left,y=e.clientY-r.top;const hit=[...hits.current].reverse().find(h=>x>=Math.min(...h.points.map(p=>p[0]))&&x<=Math.max(...h.points.map(p=>p[0]))&&y>=Math.min(...h.points.map(p=>p[1]))&&y<=Math.max(...h.points.map(p=>p[1])));if(hit)onSelect(hit.ref);}} onPointerCancel={()=>drag.current=null}/></div>
    <div className="viewer-status">Drag to orbit · Shift-drag to pan · Approximate component envelopes (illustrative height) · PCB thickness {board.thickness??'unknown'} {board.thickness?'mm':''}</div></div>;
}
