import React,{useEffect,useRef,useState} from 'react';
import {call} from './review-api';
import Board from './Board';
import Board3D from './Board3D';
import Assembly,{Stackup} from './Assembly';
import LayerPanel from './LayerPanel';
import {availableLayers} from './viewer-layers.mjs';
import {WorkspaceFrame} from './WorkspaceFrame';
const encode=bytes=>{let binary='';for(let i=0;i<bytes.length;i+=8192)binary+=String.fromCharCode(...bytes.subarray(i,i+8192));return btoa(binary);};

export default function PersonalLibrary({onBack}){
  const [list,setList]=useState(null),[opened,setOpened]=useState(null),[error,setError]=useState(''),[busy,setBusy]=useState(false);
  const file=useRef(null);
  const [locate,setLocate]=useState(null);
  const [selected,setSelected]=useState(''),[view,setView]=useState('2d'),[layers,setLayers]=useState({}),[appearance,setAppearance]=useState({}),[corrections,setCorrections]=useState({}),[bottom,setBottom]=useState(false),[units,setUnits]=useState('mm'),[query,setQuery]=useState('');
  const [recipient,setRecipient]=useState(''),[confirmed,setConfirmed]=useState(false);
  async function refresh(){try{setList(await call('personal-list'));}catch(e){setError(e.message);}}
  useEffect(()=>{refresh();},[]);
  async function open(id){setBusy(true);setError('');setOpened(null);try{const board=await call('personal-open',{id});setOpened(board);setSelected('');setView('2d');setLayers({});setAppearance({});setCorrections({});}catch(e){setError(e.message);}finally{setBusy(false);}}
  async function upload(event){const source=event.target.files?.[0];event.target.value='';if(!source)return;setBusy(true);setError('');try{if(source.size>300000)throw Error('Personal files are limited to 300 KB.');const result=await call('personal-save',{name:source.name,data:encode(new Uint8Array(await source.arrayBuffer()))});await refresh();await open(result.id);}catch(e){setError(e.message);}finally{setBusy(false);}}
  async function share(accountId,revoke=false){setBusy(true);setError('');try{await call('personal-share',{id:opened.id,accountId,revoke,confirmed:true});const next=await call('personal-open',{id:opened.id});setOpened(next);setRecipient('');setConfirmed(false);}catch(e){setError(e.message);}finally{setBusy(false);}}
  const board=opened&&(opened.boards.a||opened.boards.art),part=board?.components.find(c=>c.ref===selected);
  return <main className={opened?'comparison':'hardware-list'}><header className="library-header"><button onClick={opened?()=>{setOpened(null);refresh();}:onBack}>{opened?'← My boards':'← Project boards'}</button><h1>{opened?opened.name:'My boards'}</h1></header>
    {error&&<p role="alert" className="notice error">{error}</p>}
    {busy&&<p role="status">Working…</p>}
    {!opened?<><p>Private to your Atlassian account until explicitly shared.</p><small>Your account ID: {list?.accountId||'Loading…'}</small><div className="actions"><button className="primary" disabled={busy} onClick={()=>file.current.click()}>Upload personal PCB</button><input ref={file} type="file" hidden aria-label="Personal PCB file" accept=".kicad_pcb,.zip,.gbr,.gko,.gtl,.gbl,.drl" onChange={upload}/></div>
      {list?.boards.map(item=><button key={item.id} className="review-row" onClick={()=>open(item.id)}><span>{item.name}<small>{item.owner?'Owned by you':'Shared with you'} · {item.format}</small></span></button>)}</>:
      <><nav className="workbench-navigation"><button aria-selected={view==='2d'} onClick={()=>setView('2d')}>PCB Viewer</button><button aria-selected={view==='3d'} onClick={()=>setView('3d')}>3D Viewer</button>{board.format==='kicad'&&<><button aria-selected={view==='assembly'} onClick={()=>setView('assembly')}>BOM & Assembly</button></>}</nav>
        <WorkspaceFrame><section className="viewer">{view==='3d'?<Board3D board={board} selected={selected} onSelect={setSelected}/>:<Board board={board} revisionKey={opened.id} selected={selected} focus={locate} onSelect={setSelected} toggles={layers} appearance={appearance} layerOverrides={corrections} diff={[]} pins={[]} baselinePins={[]} bottom={bottom} onBottom={setBottom} units={units} onUnits={setUnits} onClearSelection={()=>setSelected('')}/>}</section>
          <div className="inspection-column"><aside className="inspection-panel">
            {opened.owner&&<details><summary>Sharing</summary><label>Recipient account ID<input aria-label="Recipient account ID" value={recipient} onChange={e=>setRecipient(e.target.value)}/></label><label><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/>Grant this account read access to the source file</label><button disabled={!confirmed||!recipient||busy} onClick={()=>share(recipient)}>Share board</button>{opened.shares?.map(account=><div key={account}><small>{account}</small><button disabled={busy} onClick={()=>share(account,true)}>Revoke access</button></div>)}</details>}
            {part&&<section><h3>{part.ref} · {part.value}</h3><p>{part.footprint}</p>{part.pads.map((p,i)=><p key={i}>Pin {p.pin} · {p.net||'Unconnected'}</p>)}</section>}
            {view==='assembly'?<><input aria-label="Search BOM" placeholder="Search BOM" value={query} onChange={e=>setQuery(e.target.value)}/><Assembly board={board} keyId={opened.id} selected={selected} query={query} onSelect={ref=>{setSelected(ref);setLocate({ref});}}/></>:view==='3d'?board.format==='kicad'?<Stackup board={board}/>:<p className="muted">Physical stackup unavailable in fabrication data.</p>:<LayerPanel layers={availableLayers(board,null,corrections)} toggles={layers} onToggle={setLayers} appearance={appearance} onAppearance={setAppearance} onCorrection={(id,kind)=>setCorrections(v=>({...v,[id]:kind}))}/>}
          </aside></div></WorkspaceFrame></>}
  </main>;
}
