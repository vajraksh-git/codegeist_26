import React, { useEffect, useMemo, useState } from 'react';
import { alignDrills, identityAlignment } from './viewer-geometry.mjs';
import { drillCenters } from './pcb-geometry.mjs';
import { geometryDifference } from './geometry-comparison';
import { downloadBlob, layerDifferenceCsv, layerReportHtml } from './viewer-export.mjs';

export default function GeometryControls({older,newer,layers,layer,onLayer,alignment,onAlignment,enabled,onResult,onFocus,drillChoices}) {
  const [result,setResult]=useState(null),[error,setError]=useState(''),[region,setRegion]=useState(-1);
  const [pairs,setPairs]=useState(['','','','']);
  const [drillFiles,setDrillFiles]=useState(['','']);
  const choices=useMemo(()=>(drillChoices||[]).filter(board=>drillCenters(board).length>=2),[drillChoices]);
  const holes=useMemo(()=>[drillCenters(choices[Number(drillFiles[0])]&&drillFiles[0]!==''?choices[Number(drillFiles[0])]:older),
    drillCenters(choices[Number(drillFiles[1])]&&drillFiles[1]!==''?choices[Number(drillFiles[1])]:newer)],[older,newer,choices,drillFiles]);
  const selected=layers.find(item=>item.id===layer)||layers[0];
  useEffect(()=>{
    setResult(null);onResult(null);setRegion(-1);setError('');
    if(!enabled||!selected) return;
    let cancelled=false;
    const timer=setTimeout(()=>{
      try {
        const diff=geometryDifference(older,newer,selected.older,selected.newer,alignment);
        if(!cancelled){setResult(diff);onResult(diff);}
      } catch(e) {if(!cancelled)setError(e.message);}
    },0);
    return ()=>{cancelled=true;clearTimeout(timer);};
  },[older,newer,selected?.older,selected?.newer,alignment,enabled,onResult]);
  function applyDrills() {
    try {
      const selectedHoles=pairs.map((value,i)=>holes[i<2?0:1][Number(value)]?.point);
      if(pairs.some(value=>value==='')||selectedHoles.some(point=>!point)) throw Error('Choose all four corresponding drill centers.');
      const fit=alignDrills(selectedHoles.slice(0,2),selectedHoles.slice(2));
      if(fit.residual>.1) throw Error('Drill spacing differs by '+fit.residual.toFixed(3)+' mm; choose corresponding holes.');
      onAlignment(fit.alignment);setError('');
    } catch(e) {setError(e.message);}
  }
  function step(delta) {
    if(!result?.regions.length) return;
    const index=((region<0?(delta>0?-1:0):region)+delta+result.regions.length)%result.regions.length;
    setRegion(index);onFocus({point:result.regions[index]});
  }
  const report=()=>({older:older.name,newer:newer.name,layer:selected.label,alignment,result});
  return <section className="geometry-tools">
    <details>
      <summary>Align Older to Newer</summary>
      <div className="alignment-fields">
        {['x','y','angle'].map(axis=><label key={axis}>{axis==='angle'?'Rotation (°)':axis.toUpperCase()+' (mm)'}
          <input type="number" step={axis==='angle'?.1:.01} min={axis==='angle'?-360:-100000} max={axis==='angle'?360:100000}
            value={alignment[axis]} onChange={event=>{const value=Number(event.target.value);if(Number.isFinite(value))onAlignment({...alignment,[axis]:Math.max(axis==='angle'?-360:-100000,Math.min(axis==='angle'?360:100000,value))});}}/>
        </label>)}
      </div>
      <small>Rotation and translation use the canvas coordinate system (Y down). Source files stay locked.</small>
      <button type="button" onClick={()=>onAlignment(identityAlignment)}>Reset alignment</button>
      {choices.length>0&&drillFiles.map((value,index)=><label key={index}>{index===0?'Older drill file':'Newer drill file'}
        <select aria-label={index===0?'Older drill file':'Newer drill file'} value={value} onChange={event=>{setDrillFiles(prev=>prev.map((v,i)=>i===index?event.target.value:v));setPairs(['','','','']);}}>
          <option value="">Use selected comparison layer</option>{choices.map((board,i)=><option key={i} value={i}>{board.name}</option>)}
        </select></label>)}
      {holes.every(list=>list.length>=2)&&<details><summary>Corresponding drill holes</summary>
        {holes.some(list=>list.length>2000)&&<small>Showing the first 2,000 verified drill centers per source.</small>}
        {pairs.map((value,i)=><label key={i}>{i<2?'Older':'Newer'} hole {i%2+1}
          <select aria-label={(i<2?'Older':'Newer')+' hole '+(i%2+1)} value={value} onChange={event=>setPairs(previous=>previous.map((v,j)=>j===i?event.target.value:v))}>
            <option value="">Select drill center</option>{holes[i<2?0:1].slice(0,2000).map((hole,index)=><option key={index} value={index}>{hole.label}</option>)}
          </select></label>)}
        <button type="button" onClick={applyDrills}>Align drill centers</button>
      </details>}
    </details>
    {enabled&&<><label>Geometry layer<select aria-label="Geometry layer" value={selected?.id||''} onChange={event=>onLayer(event.target.value)}>
      {layers.map(item=><option key={item.id} value={item.id}>{item.label}</option>)}</select></label>
      {result?<div className="geometry-results">
        <small>Raster XOR · {result.pitch.toFixed(4)} mm/pixel · supported plotted geometry</small>
        {(result.omittedOlder>0||result.omittedNewer>0)&&<p className="notice">Unsupported pad outlines omitted: Older {result.omittedOlder}, Newer {result.omittedNewer}.</p>}
        <p><span className="xor-older">Older only</span> {result.removed} pixels · <span className="xor-newer">Newer only</span> {result.added} pixels</p>
        <div className="actions"><button disabled={!result.regions.length} onClick={()=>step(-1)}>Previous area</button>
        <span>{region<0?0:region+1}/{result.regions.length}</span><button disabled={!result.regions.length} onClick={()=>step(1)}>Next area</button></div>
        <div className="actions"><button onClick={()=>downloadBlob(new Blob([layerDifferenceCsv(report())],{type:'text/csv;charset=utf-8'}),'layer-differences.csv')}>Export layer CSV</button>
        <button onClick={()=>downloadBlob(new Blob([layerReportHtml(report())],{type:'text/html;charset=utf-8'}),'layer-report.html')}>Printable layer report</button></div>
      </div>:!error&&<p role="status">{selected?"Comparing layer geometry…":"No supported layer geometry."}</p>}
    </>}
    {error&&<p role="alert" className="notice error">{error}</p>}
  </section>;
}
