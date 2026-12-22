import React from 'react';
import { layerLabels } from '../../../src/pcb/layers.mjs';
import { isVisible, layerColor, layerGroup } from './viewer-layers.mjs';

export default function LayerPanel({ layers, toggles, onToggle, onCorrection }) {
  const groups = new Map();
  for (const layer of layers) {
    const group = layerGroup(layer.kind);
    if (!groups.has(group)) groups.set(group, []);
    groups.get(group).push(layer);
  }
  function setAll(value, only) {
    onToggle(previous => ({ ...previous, ...Object.fromEntries(layers.map(layer => [layer.id, only ? layer.id === only : value])) }));
  }
  return <div className="layer-panel">
    <div className="viewer-controls"><button type="button" onClick={() => setAll(true)}>Show all</button><button type="button" className="quiet" onClick={() => setAll(false)}>Hide all</button></div>
    {!layers.length && <p className="muted">No supported artwork layers.</p>}
    {[...groups].map(([group, entries]) => <fieldset key={group} className="layer-group"><legend>{group} <span className="count">({entries.length})</span></legend>
      {entries.map(layer => <div key={layer.id} className="layer-row">
        <label><input type="checkbox" checked={isVisible(layer.id, toggles)} onChange={e => onToggle(previous => ({ ...previous, [layer.id]: e.target.checked }))}/><span className="layer-swatch" style={{ backgroundColor: layerColor(layer.kind) }}/><span>{layer.label}{layer.filename && <small>{layer.filename}</small>}</span></label>
        <button type="button" className="quiet" aria-label={'Isolate ' + (layer.filename || layer.label)} title="Show only this layer" onClick={() => setAll(false, layer.id)}>Isolate</button>
        {layer.filename && <select aria-label={'Layer type for ' + layer.filename} value={layer.kind} onChange={e => onCorrection(layer.id, e.target.value)}>
          {[...new Set([layer.kind, ...Object.keys(layerLabels)])].map(kind => <option key={kind} value={kind}>{layerLabels[kind] || kind}</option>)}
        </select>}
      </div>)}
    </fieldset>)}
  </div>;
}
