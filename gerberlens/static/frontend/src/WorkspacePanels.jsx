import React from 'react';
import { bomCsv, downloadBlob } from './viewer-export.mjs';

export function ViewerInspector({ search, results, details, query, manufacturing, artworkMatched }) {
  if (manufacturing) return <>{!artworkMatched && <p className="muted">Fabrication source has no verified PCB revision association.</p>}</>;
  return <>{search}{results}{details || (!query.trim() && <p className="muted">Select a component to inspect its footprint and connections.</p>)}</>;
}

export function ComparisonInspector({search, details, changes, changeCount, activeIndex, selected, selectedField, onStep, onSelect,
  filter, onFilter, categories, category, titleFor}) {
  return <>
    <div className="section-head">
      <h2>Changes <span className="count">{changeCount}</span></h2>
      {!!changes.length && <div className="change-stepper" role="group" aria-label="Step through changes">
        <button type="button" aria-label="Previous change" onClick={()=>onStep(-1)}>←</button>
        <span className="count">{activeIndex >= 0 ? (activeIndex + 1) + '/' + changes.length : changes.length}</span>
        <button type="button" aria-label="Next change" onClick={()=>onStep(1)}>→</button>
      </div>}
    </div>
    {search}
    <div className="filters">
      <select aria-label="Change category" value={filter} onChange={event=>onFilter(event.target.value)}>
        {categories.map(name=><option key={name}>{name}</option>)}
      </select>
    </div>
    {details}
    {changes.map((change,index)=><button key={change.ref+change.field+index}
      className={'finding-row '+(selected===change.ref&&selectedField===change.field?'chosen':'')}
      onClick={()=>onSelect(change.ref,change.field)}>
      <span className={'ref-tag '+change.kind}>{change.ref}</span>
      <span><strong>{titleFor(change)}</strong><small>{change.before} → <b>{change.after}</b>{category(change)==='Position changed'?' mm':''}</small></span>
    </button>)}
    {!changes.length && <p className="muted">{changeCount?'No matching changes.':'No supported changes detected.'}</p>}
  </>;
}

export function BomInspector({ search, details, board, components, count, query, matches, selected, onSelect }) {
  const exportCsv=()=>downloadBlob(new Blob([bomCsv(board)],{type:'text/csv;charset=utf-8'}),board.name+'-bom.csv');
  return <>
    <div className="section-head"><h2>{count} components</h2>{count>0&&<button onClick={exportCsv}>Export BOM CSV</button>}</div>
    {search}
    {details}
    {count ? <table className="component-table">
      <thead><tr><th>Ref</th><th>Value</th><th>Footprint</th></tr></thead>
      <tbody>{components.map(component=><tr key={component.ref} className={selected===component.ref?'selected-row':''}>
        <td><button className="ticket" aria-pressed={selected===component.ref} onClick={()=>onSelect(component.ref)}>{component.ref}</button>
          {query.trim()&&matches.has(component.ref)&&<small className="match-hint">{matches.get(component.ref).matchedFields.join(', ')}</small>}
        </td><td>{component.value}</td><td>{component.footprint}</td>
      </tr>)}</tbody>
    </table> : <p className="muted">Component metadata is unavailable.</p>}
    {count>0&&!components.length&&<p className="muted">No matching components.</p>}
  </>;
}
