import React from 'react';
import { layerLabels } from '../../../src/pcb/layers.mjs';
import { isVisible, layerAppearance, orderedLayers } from './viewer-layers.mjs';

export default function LayerPanel({ layers, toggles, onToggle, onCorrection, appearance={}, onAppearance }) {
  const ordered=orderedLayers(layers,appearance);
  function move(id,delta) {
    const index=ordered.findIndex(layer=>layer.id===id), next=index+delta;
    if(next<0||next>=ordered.length) return;
    const reordered=[...ordered];
    [reordered[index],reordered[next]]=[reordered[next],reordered[index]];
    onAppearance(previous=>({...previous,...Object.fromEntries(reordered.map((layer,order)=>[layer.id,{...previous[layer.id],order}]))}));
  }
  const edit=(id,patch)=>onAppearance(previous=>({...previous,[id]:{...previous[id],...patch}}));
  function setAll(value, only) {
    onToggle(previous => ({ ...previous, ...Object.fromEntries(layers.map(layer => [layer.id, only ? layer.id === only : value])) }));
  }
  return <div className="layer-panel">
    <div className="viewer-controls"><button type="button" onClick={() => setAll(true)}>Show all</button><button type="button" className="quiet" onClick={() => setAll(false)}>Hide all</button></div>
    {!layers.length && <p className="muted">No supported artwork layers.</p>}
    {ordered.map((layer,index) => <div key={layer.id} className="layer-row">
      <label><input type="checkbox" checked={isVisible(layer.id,toggles)} onChange={e=>onToggle(previous=>({...previous,[layer.id]:e.target.checked}))}/>
        <span>{layer.label}{layer.filename&&<small>{layer.filename}</small>}</span></label>
      <button type="button" className="quiet" aria-label={'Isolate '+(layer.filename||layer.label)} onClick={()=>setAll(false,layer.id)}>Isolate</button>
      <input type="color" aria-label={'Color '+(layer.filename||layer.label)} value={layerAppearance(layer,appearance).color} onChange={e=>edit(layer.id,{color:e.target.value})}/>
      <label className="layer-opacity">Opacity <input type="range" min="0" max="1" step=".05" aria-label={'Opacity '+(layer.filename||layer.label)} value={layerAppearance(layer,appearance).opacity} onChange={e=>edit(layer.id,{opacity:Number(e.target.value)})}/></label>
      <button type="button" disabled={!index} aria-label={'Move '+(layer.filename||layer.label)+' earlier'} onClick={()=>move(layer.id,-1)}>↑</button>
      <button type="button" disabled={index===ordered.length-1} aria-label={'Move '+(layer.filename||layer.label)+' later'} onClick={()=>move(layer.id,1)}>↓</button>
        {layer.filename && <select aria-label={'Layer type for ' + layer.filename} value={layer.kind} onChange={e => onCorrection(layer.id, e.target.value)}>
          {[...new Set([layer.kind, ...Object.keys(layerLabels)])].map(kind => <option key={kind} value={kind}>{layerLabels[kind] || kind}</option>)}
        </select>}
      </div>)}
  </div>;
}
