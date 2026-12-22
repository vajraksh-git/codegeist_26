import React,{useState,useEffect} from 'react';
function Drawing({geometry=[],parts=[],selected,onSelect}){
  const points=[...geometry.flatMap(g=>g.points||[g.point]),...parts.flatMap(p=>[p.point,...p.graphics.flatMap(g=>g.points||[g.point])])].filter(Boolean);
  const [x,y,u,v]=points.reduce(([x,y,u,v],p)=>[Math.min(x,p[0]),Math.min(y,p[1]),Math.max(u,p[0]),Math.max(v,p[1])],[0,0,10,10]);
  const [view,setView]=useState({zoom:1,x:0,y:0});
  const shape=(g,i)=>g.type==='line'?<polyline key={i} points={g.points.map(p=>p.join(',')).join(' ')} fill="none" stroke={g.bus?'#4799e0':'#68be92'} strokeWidth=".25"/>:g.type==='circle'?<circle key={i} cx={g.point[0]} cy={g.point[1]} r={g.r} fill="none" stroke="#e0c988" strokeWidth=".2"/>:<text key={i} x={g.point[0]} y={g.point[1]-.4} fontSize="1.5" fill="#dce6ed">{g.text}</text>;
  return <><div className="viewer-controls"><button onClick={()=>setView(v=>({...v,zoom:Math.min(v.zoom*1.3,20)}))}>Zoom in</button><button onClick={()=>setView(v=>({...v,zoom:Math.max(v.zoom/1.3,.5)}))}>Zoom out</button><button onClick={()=>setView({zoom:1,x:0,y:0})}>Fit</button></div><svg className="schematic-drawing" aria-label="Schematic geometry" viewBox={[(x-5)+view.x,(y-5)+view.y,(u-x+10)/view.zoom,(v-y+10)/view.zoom].join(' ')}>{geometry.map(shape)}{parts.map((part,i)=><g key={part.ref+i} role="button" tabIndex="0" aria-label={'Select '+part.ref} onClick={()=>onSelect?.(part.ref)} onKeyDown={e=>{if(e.key==='Enter')onSelect?.(part.ref);}}>{part.graphics.map(shape)}<circle cx={part.point[0]} cy={part.point[1]} r={part.ref===selected?2:1.2} fill={part.ref===selected?'#ffd166':'#284d63'} opacity=".8"/><text x={part.point[0]+2} y={part.point[1]-1} fontSize="1.6" fill={part.ref===selected?'#ffd166':'#f1e5ac'}>{part.ref} {part.value}</text>{!part.resolved&&<text x={part.point[0]+2} y={part.point[1]+1} fontSize="1.2" fill="#aebbc9">Symbol unavailable</text>}</g>)}</svg></>;
}
export default function DocumentViewer({documents,selected,onSelect,Board}){
  const [index,setIndex]=useState(0),[symbol,setSymbol]=useState(0),[bottom,setBottom]=useState(false),[units,setUnits]=useState('mm');
  const doc=documents[index]||documents[0];
  useEffect(()=>setSymbol(0),[doc]);
  if(!doc)return null;
  return <div className="board-shell"><label>Design document <select aria-label="Design document" value={index} onChange={e=>setIndex(Number(e.target.value))}>{documents.map((d,i)=><option key={i} value={i}>{d.name}</option>)}</select></label>
    {doc.kind==='schematic'&&<><Drawing key={doc.name} geometry={doc.geometry} parts={doc.parts} selected={selected} onSelect={onSelect}/><small>Reference cross-probing uses the selected local schematic. {doc.sheets?.length>0&&'Referenced sheets: '+doc.sheets.join(', ')}</small></>}
    {doc.kind==='symbols'&&<><select aria-label="Library symbol" value={symbol} onChange={e=>setSymbol(Number(e.target.value))}>{doc.symbols.map((s,i)=><option key={i} value={i}>{s.name}</option>)}</select><Drawing key={symbol} geometry={doc.symbols[symbol]?.graphics}/></>}
    {doc.kind==='footprint'&&<Board board={doc.board} revisionKey={doc.name} toggles={{}} diff={[]} pins={[]} baselinePins={[]} units={units} bottom={bottom} onBottom={setBottom} onUnits={setUnits} onSelect={()=>{}}/>}
    {doc.kind==='project'&&<section className="document-project"><h3>Project metadata</h3><p>Schema version {doc.version??'Unknown'}</p><p>Sections: {doc.sections.join(', ')}</p>{doc.netclasses.map((c,i)=><p key={i}>{c.name} · Clearance {c.clearance??'Unknown'} · Track width {c.trackWidth??'Unknown'}</p>)}</section>}
  </div>;
}
