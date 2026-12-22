import React,{useState,useMemo} from 'react';
import { searchBoard } from './value-search.mjs';
import {bomCsv,downloadBlob} from './viewer-export.mjs';
export function Stackup({board}){
  const stack=board.stackup||[],known=stack.length>0&&stack.every(layer=>typeof layer.thickness==='number'),total=stack.reduce((sum,layer)=>sum+(layer.thickness||0),0);
  return <section className="stackup"><h3>Physical stackup</h3><p>Board thickness: {board.thickness==null?'Unknown':board.thickness+' mm'}</p>
    {known&&total>0&&<div className="stackup-visual" role="img" aria-label="Declared stackup thickness proportions">{stack.map((layer,i)=><div key={i} title={layer.name+' · '+layer.thickness+' mm'} style={{height:Math.max(2,layer.thickness/total*120),background:/copper/i.test(layer.type||'')?'#dc905c':'#507c65'}}/>)}</div>}
    {board.stackup?.length?<table className="component-table"><thead><tr><th>Layer</th><th>Material / type</th><th>Thickness (mm)</th></tr></thead><tbody>{board.stackup.map((layer,i)=><tr key={i}><td>{layer.name}</td><td>{layer.material||layer.type||'Unknown'}</td><td>{layer.thickness??'Unknown'}</td></tr>)}</tbody></table>:<><p className="muted">Physical layer thickness and material were not supplied.</p><ol>{board.copperLayers.map(layer=><li key={layer}>{layer}</li>)}</ol></>}
  </section>;
}
export default function Assembly({board,selected,onSelect,query='',keyId,showExport=true}){
  const storageKey='gerberlens.assembly.'+keyId;
  const [checked,setChecked]=useState(()=>{try{return JSON.parse(localStorage.getItem(storageKey)||'{}')}catch{return {}}});
  const [grouped,setGrouped]=useState(true);
  const groups=useMemo(()=>{const map=new Map(),matched=query.trim()?new Set(searchBoard(board,query).components.map(part=>part.ref)):null;for(const part of board.components){if(matched&&!matched.has(part.ref))continue;const id=grouped?JSON.stringify([part.value,part.footprint,part.part]):part.ref;if(!map.has(id))map.set(id,[]);map.get(id).push(part);}return [...map.values()];},[board,query,grouped]);
  function toggle(ref){setChecked(previous=>{const next={...previous,[ref]:!previous[ref]};try{localStorage.setItem(storageKey,JSON.stringify(next))}catch{}return next;});}
  return <section className="assembly"><div className="section-head"><h3>Assembly checklist</h3><span>{board.components.filter(p=>checked[p.ref]).length}/{board.components.length} checked</span></div><small>Personal checklist for this source in this browser.</small>
    <div className="actions"><label><input type="checkbox" checked={grouped} onChange={e=>setGrouped(e.target.checked)}/>Group by part</label>{showExport&&<button onClick={()=>downloadBlob(new Blob([bomCsv(board)],{type:'text/csv'}),board.name+'-bom.csv')}>Export grouped BOM</button>}</div>
    {groups.map(parts=><details key={parts[0].ref} open={parts.some(p=>p.ref===selected)||undefined}><summary>{parts.length} × {parts[0].value||'Unknown value'} · {parts[0].footprint}</summary>{parts.map(p=><div className={'assembly-row '+(selected===p.ref?'selected-row':'')} key={p.ref}><label><input type="checkbox" checked={!!checked[p.ref]} onChange={()=>toggle(p.ref)}/>{p.ref}</label><button onClick={()=>onSelect(p.ref)}>Locate</button><small>{p.layer}</small></div>)}</details>)}
  </section>;
}
