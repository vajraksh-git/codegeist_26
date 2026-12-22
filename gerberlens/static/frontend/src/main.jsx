import React, { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { events, router, view, Modal, NavigationTarget } from '@forge/bridge';
import './style.css';
const PersonalLibrary=lazy(()=>import('./PersonalLibrary'));
import ReviewWorkspace from './ReviewWorkspace';
import { boardChangeEvent, call, friendlyName, revisionLabel } from './review-api';

function Hub({projectKey}) {
  const [data,setData]=useState(null),[selected,setSelected]=useState(''),[error,setError]=useState('');
  const geometryCache=useRef(new Map());
  const [personal,setPersonal]=useState(false);
  const refresh=()=>call('hub',{compact:true}).then(r=>{setData(r);setError('')}).catch(e=>setError(e.message));
  useEffect(()=>{refresh();},[]);
  if(personal)return <PersonalLibrary onBack={()=>{setPersonal(false);refresh();}}/>;
  if(selected) return <main className="hardware-page"><button className="back-link" onClick={()=>{setSelected('');refresh();}}>← Project boards</button>
    <ReviewWorkspace key={selected} issueKey={selected} projectKey={projectKey} geometryCache={geometryCache.current} boardName={friendlyName(data?.boards.find(board=>board.issueKey===selected)?.name)}/></main>;
  return <main className="hardware-list"><header className="library-header"><h1>Project boards</h1><button onClick={()=>setPersonal(true)}>My boards</button><span>{projectKey}</span></header>
    {error && <p role="alert">{error} <button onClick={refresh}>Retry</button></p>}
    {data?.unavailableCount>0 && <p role="status">Some boards couldn’t be checked. <button onClick={refresh}>Retry</button></p>}
    {!data ? <p>Loading boards…</p> : data.boards.length===0 ? <p className="muted">No boards yet. Open a PCB from a Jira issue to get started.</p> :
      data.boards.map(b=>
      <button className="review-row" key={b.issueKey} onClick={()=>setSelected(b.issueKey)}>
        <img src="./icon.svg" alt=""/><span><strong>{friendlyName(b.name)}</strong>
        <small>{b.issueKey}{b.summary && b.summary!==b.issueKey?' · '+b.summary:''} · {b.filenames?.map(revisionLabel).join(' → ') || 'Fabrication'} · {b.flags} changes</small>
</span><span aria-hidden="true">›</span>
      </button>)}
  </main>;
}
function IssueCard({issueKey,projectKey}) {
  const [info,setInfo]=useState(null), [choice,setChoice]=useState(''), [error,setError]=useState('');
  const generation=useRef(0);
  const refresh=useCallback(async()=>{
    const request=++generation.current;
    try {
      const result=await call('issue-card',{issueKey});
      if(request===generation.current){setInfo(result);setError('');}
    } catch(e) {
      if(request===generation.current){setInfo(null);setError(e.message);}
    }
  },[issueKey]);
  useEffect(()=>{
    refresh();
    window.addEventListener('focus',refresh);
    return ()=>{generation.current++;window.removeEventListener('focus',refresh);};
  },[refresh]);
  const boardKey=info?.boardKey || (info?.choices?.includes(choice) ? choice : null);
  useEffect(()=>{
    const subscription=events.on(boardChangeEvent,async event=>{
      if(event?.issueKey===issueKey || event?.issueKey===boardKey)await refresh();
    }).catch(()=>null);
    return ()=>{subscription.then(listener=>listener?.unsubscribe()).catch(()=>{});};
  },[issueKey,boardKey,refresh]);
  const canOpen=info?.registered || !!(choice && boardKey===choice);
  const open=async()=>{
    try {
      await new Modal({resource:'main',size:'xlarge',context:{workspace:true,importing:!canOpen,boardKey:boardKey || issueKey},onClose:()=>{refresh();}}).open();
    } catch(e){setError(e.message);}
  };
  const openWorkspace=()=>{
    if(!projectKey)return;
    router.navigate({target:NavigationTarget.Module,moduleKey:'gerberlens-hub',projectKey}).catch(e=>setError(e.message));
  };
  return <section className="issue-card">
    <strong>{info?.name || issueKey}</strong>
    <p role="status">{error || (info ? info.message : 'Reading board…')}</p>
    {info?.choices?.length>0 && <select aria-label="Associated board" value={boardKey || ''} onChange={e=>setChoice(e.target.value)}><option value="">Select board</option>{info.choices.map(k=><option key={k}>{k}</option>)}</select>}
    {info && <div className="actions"><button className="primary" disabled={!!(info.choices?.length&&!boardKey)} onClick={open}>{canOpen ? 'View in GerberLens' : 'Open PCB'}</button>{canOpen&&projectKey&&<button type="button" className="quiet" onClick={openWorkspace}>Full workspace ↗</button>}</div>}
    {error && <button onClick={refresh}>Retry</button>}
  </section>;
}
function App() {
  useEffect(()=>{view.theme?.enable().catch(()=>{});},[]);
  const [ctx, setCtx] = useState(null),
    [error, setError] = useState('');
  useEffect(() => {
    view
      .getContext()
      .then(setCtx)
      .catch((e) => setError(e.message));
  }, []);
  if (error)
    return (
      <div role="alert" className="notice error">
        {error}
      </div>
    );
  if (!ctx) return <p className="loading">Connecting to Jira…</p>;
  return ctx.extension.issue ? (
    ctx.extension.modal?.workspace ? <ReviewWorkspace issueKey={ctx.extension.modal.boardKey || ctx.extension.issue.key} projectKey={ctx.extension.project?.key} inModal /> : <IssueCard key={ctx.extension.issue.key} issueKey={ctx.extension.issue.key} projectKey={ctx.extension.project?.key} />
  ) : (
    <Hub projectKey={ctx.extension.project.key} />
  );
}
createRoot(document.getElementById('root')).render(<Suspense fallback={<p className="loading">Loading GerberLens…</p>}><App /></Suspense>);
