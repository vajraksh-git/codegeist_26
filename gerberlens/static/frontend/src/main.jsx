import React, { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { events, invoke, router, view, rovo, Modal, NavigationTarget } from '@forge/bridge';
import { jiraPath } from '../../../src/navigation.mjs';
import { availableLayers } from './viewer-layers.mjs';
import { bomCsv, downloadBlob } from './viewer-export.mjs';
import { displayLength } from './viewer-geometry.mjs';
import { componentCategory } from './component-category.mjs';
import { searchBoard } from './value-search.mjs';
import { uploadHardware } from './upload';
import './style.css';
const Board = lazy(() => import('./Board'));
const LayerPanel = lazy(() => import('./LayerPanel'));
const ImportDrawer = lazy(() => import('./ImportDrawer'));
const emptyList = Object.freeze([]);
const emptyMap = Object.freeze({});
const boardChangeEvent = 'gerberlens-board-files-changed';

const PREFS_KEY = 'gerberlens.viewerPrefs.v1';
const defaultPrefs = { layers: {}, artworkVisibility: {}, bottom: false, units: 'mm', annotations: true, corrections: {} };
function loadViewerPreferences() {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (!raw) return { ...defaultPrefs };
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return { ...defaultPrefs };
    return {
      layers: parsed.layers && typeof parsed.layers === 'object' ? parsed.layers : {},
      artworkVisibility: parsed.artworkVisibility && typeof parsed.artworkVisibility === 'object' ? parsed.artworkVisibility : {},
      bottom: typeof parsed.bottom === 'boolean' ? parsed.bottom : false,
      units: parsed.units === 'in' ? 'in' : 'mm',
      annotations: typeof parsed.annotations === 'boolean' ? parsed.annotations : true,
      corrections: parsed.corrections && typeof parsed.corrections === 'object' ? parsed.corrections : {},
    };
  } catch {
    return { ...defaultPrefs };
  }
}
function saveViewerPreferences(prefs) {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch { /* Storage may be unavailable in restricted iframes. */ }
}
const viewerPreferences = loadViewerPreferences();
async function call(name, input = {}) {
  // Bound abandoned reads without cancelling or retrying a mutation.
  const read = ['panel','file-details','hub','live'].includes(name);
  let timer;
  let response;
  try {
    const request=invoke(name,input);
    response=read?await Promise.race([request,new Promise((_,reject)=>{
      timer=setTimeout(()=>reject(Error('Jira took too long to respond. Try again.')),25000);
    })]):await request;
  } finally {clearTimeout(timer);}
  if (response?.error) throw Object.assign(Error(response.error),{code:response.code,status:response.status});
  if (response.data?.sourcePack) {
    const { openReview } = await import('../../../src/pcb/open-review.mjs');
    return openReview(response.data);
  }
  return response.data;
}
function Ticket({ id, children }) {
  return (
    <button className="ticket" onClick={() => router.open(jiraPath(id))}>
      {children || id} ↗
    </button>
  );
}
const categories = ['All changes','Added','Removed','Position changed','Value changed','Connection changed','Other changes'];
function category(change) {
  if(change.kind==='added') return 'Added';
  if(change.kind==='removed') return 'Removed';
  if(change.field.startsWith('Position')) return 'Position changed';
  if(change.field==='value') return 'Value changed';
  if(change.field.startsWith('Pin ')) return 'Connection changed';
  return 'Other changes';
}
function titleFor(c) {
  const type=category(c);
  if(type==='Added'||type==='Removed')return (componentCategory(c.ref)||'Component')+' '+type.toLowerCase();
  if(type==='Connection changed') return c.field+' · Connection changed';
  return type==='Position changed'?type+' · '+c.field.replace('Position · ',''):type==='Other changes'?c.field+' changed':type;
}
function initialsFor(name='') {
  const parts=String(name).trim().split(/\s+/).filter(Boolean);
  return parts.length?parts.slice(0,2).map(p=>p[0].toUpperCase()).join(''):'?';
}
function relativeTime(value) {
  const time=new Date(value||0).getTime();
  if(!time)return '—';
  const diffSec=Math.max(0,Math.floor((Date.now()-time)/1000));
  if(diffSec<60)return 'just now';
  if(diffSec<3600)return Math.floor(diffSec/60)+'m ago';
  if(diffSec<86400)return Math.floor(diffSec/3600)+'h ago';
  if(diffSec<604800)return Math.floor(diffSec/86400)+'d ago';
  return new Date(time).toLocaleDateString();
}
function SubtaskDialog({ draft, issueKey, busy, onChangeTitle, onSubmit, onCancel }) {
  const dialogRef=useRef(null);
  useEffect(()=>{
    const el=dialogRef.current;
    if(el && !el.open)el.showModal();
    return ()=>{if(el?.open)el.close();};
  },[]);
  const created=!!draft.result && !draft.associationPending;
  const submitting=busy==='Creating…';
  return (
    <dialog
      ref={dialogRef}
      className="task-dialog"
      aria-labelledby="task-dialog-title"
      onCancel={e=>{e.preventDefault();if(!submitting)onCancel();}}
    >
      <div className="section-head">
        <h2 id="task-dialog-title">{created?'Jira task created':draft.associationPending?'Save task link':'Create Jira task'}</h2>
        <button type="button" className="quiet" aria-label="Close dialog" disabled={submitting} onClick={onCancel}>×</button>
      </div>
      <p className="task-dialog-meta">
        <span>Component: <strong>{draft.componentRef}</strong></span>
        {draft.versionName&&<span>{draft.versionName}</span>}
        {draft.issueType&&<span>{draft.issueType}</span>}
        <span>Parent: {issueKey}</span>
      </p>
      {created ? (
        <div className="task-dialog-done">
          <p role="status">Created <strong>{draft.result}</strong> on {issueKey}.</p>
          <div className="actions">
            <button type="button" className="primary" onClick={()=>router.open(jiraPath(draft.result))}>Open in Jira</button>
            <button type="button" onClick={onCancel}>Done</button>
          </div>
        </div>
      ) : (
        <form onSubmit={onSubmit}>
          <label>
            Task title
            <input
              required
              autoFocus
              disabled={submitting||draft.associationPending}
              maxLength={240}
              value={draft.summary}
              onChange={e=>onChangeTitle(e.target.value)}
            />
          </label>
          <div className="task-dialog-comment">
            <small>From comment</small>
            <p>{draft.description}</p>
          </div>
          {draft.error&&<p className="notice error" role="alert">{draft.error}</p>}
          {draft.associationPending&&draft.result&&(
            <p role="status">Created <strong>{draft.result}</strong>. Retry below to save its link without creating another issue.</p>
          )}
          <div className="actions">
            <button type="button" disabled={submitting} onClick={onCancel}>Cancel</button>
            {draft.result&&draft.associationPending&&(
              <button type="button" onClick={()=>router.open(jiraPath(draft.result))}>Open in Jira</button>
            )}
            <button className="primary" disabled={submitting||!draft.summary.trim()}>
              {submitting?'Creating…':draft.associationPending?'Retry saving link':'Create Jira task'}
            </button>
          </div>
        </form>
      )}
    </dialog>
  );
}
function LinkedWork({items}) {
  return items.length ? <ul className="work-list">{items.map((t,i)=><li key={(t.key||'hidden')+i}>
    {t.key && <Ticket id={t.key}/>} <span>{t.summary || 'Linked review'}</span> <small>{t.relationship?t.relationship+' · ':''}{t.status}</small>
  </li>)}</ul> : <p className="muted">No Jira tasks.</p>;
}
function Review({issueKey,projectKey='',inModal=false,startImport=false,boardName,geometryCache}) {
  const localGeometry=useRef(new Map());
  const cache=geometryCache||localGeometry.current;
  const pendingLoad=useRef(null);
  const [fileDetails,setFileDetails]=useState(null),[filesError,setFilesError]=useState(''),[fileRetry,setFileRetry]=useState(0);
  const [workspaceTab,setWorkspaceTab]=useState(startImport?'Files':'Viewer'),[boardQuery,setBoardQuery]=useState(''),[panelCollapsed,setPanelCollapsed]=useState(false);
  const [data,setData]=useState(null),[live,setLive]=useState(null),[error,setError]=useState(''),
    [busy,setBusy]=useState(''),[toast,setToast]=useState(''),[importing,setImporting]=useState(false),
    [mode,setMode]=useState('b'),[fabricationRevision,setFabricationRevision]=useState('b'),[filter,setFilter]=useState('All changes'),
    [selected,setSelected]=useState(''),[inspectBaseline,setInspectBaseline]=useState(false),[selectedField,setSelectedField]=useState(''),[locate,setLocate]=useState(null),
    [focusChanges,setFocusChanges]=useState(false),[layers,setLayers]=useState(()=>({...viewerPreferences.layers})),
    [note,setNote]=useState(''),[commentType,setCommentType]=useState('note');
  const [refreshing,setRefreshing]=useState(false),[refreshedAt,setRefreshedAt]=useState(null),[refreshError,setRefreshError]=useState(''),[taskDraft,setTaskDraft]=useState(null);
  const refreshLock=useRef(false),commentRequest=useRef(null),taskSubmitLock=useRef(false);
  const [bottom,setBottom]=useState(viewerPreferences.bottom),[units,setUnits]=useState(viewerPreferences.units),[annotations,setAnnotations]=useState(viewerPreferences.annotations),[net,setNet]=useState(''),[corrections,setCorrections]=useState(viewerPreferences.corrections);
  const [artworkVisibility,setArtworkVisibility]=useState(viewerPreferences.artworkVisibility);
  const [layersOpen,setLayersOpen]=useState(false);
  useEffect(()=>{const next={layers,artworkVisibility,bottom,units,annotations,corrections};Object.assign(viewerPreferences,next);saveViewerPreferences(next);},[layers,artworkVisibility,bottom,units,annotations,corrections]);
  const lock=useRef(false), epoch=useRef(0), mounted=useRef(true);
  const identity=data?.boardId?{boardId:data.boardId,a:data.ids?.a||null,b:data.ids?.b||null,...(!data.ids?.a&&!data.ids?.b&&data.ids?.art?{art:data.ids.art}:{})}:undefined;
  const boards=data?.boards || emptyMap, changeSet=data?.diff || emptyList;
  const actualMode=['overlay','split'].includes(mode) && !(boards.a&&boards.b)?(boards.b?'b':boards.a?'a':'art'):mode;
  const semantic=boards.b||boards.a;
  const artworkAvailable=boards.art && (!semantic || (data.fabrication?.boardId===data.boardId && data.fabrication?.artifact===data.ids.art && data.ids?.[fabricationRevision]===data.fabrication?.revision));
  const split=actualMode==='split';
  const board=actualMode==='overlay'||split?boards.b:actualMode==='art'&&!artworkAvailable?null:boards[actualMode];
  const artifactKey=JSON.stringify(data?.ids?.art || null);
  const layerOverrides=corrections[artifactKey]||emptyMap;
  const layerToggles=actualMode==='art'?(artworkVisibility[artifactKey]||emptyMap):layers;
  const updateLayerToggles=update=>{
    if(actualMode==='art')setArtworkVisibility(prev=>({...prev,[artifactKey]:update(prev[artifactKey]||{})}));
    else setLayers(update);
  };
  const layerEntries=availableLayers(board,actualMode==='overlay'||split?boards.a:null,layerOverrides);
  const cameraBounds=useMemo(()=>board?.format==='kicad'&&boards.a&&boards.b?boards.a.bounds.map((n,i)=>i<2?Math.min(n,boards.b.bounds[i]):Math.max(n,boards.b.bounds[i])):board?.bounds,[board,boards.a,boards.b]);
  const correctLayer=(id,kind)=>setCorrections(prev=>({...prev,[artifactKey]:{...prev[artifactKey],[id]:kind}}));
  const inspectionBoard=split&&inspectBaseline?boards.a:board;
  const searchResults=useMemo(()=>searchBoard(inspectionBoard,boardQuery),[inspectionBoard,boardQuery]);
  const matchedRefs=useMemo(()=>new Set(searchResults.components.map(c=>c.ref)),[searchResults]);
  const changes=changeSet.filter(c=>{
    if(filter!=='All changes'&&category(c)!==filter)return false;
    if(!boardQuery.trim())return true;
    return [c.ref,c.field,c.before,c.after,titleFor(c)].join(' ').toLowerCase().includes(boardQuery.trim().toLowerCase()) || matchedRefs.has(c.ref);
  });
  const component=inspectionBoard?.components.find(c=>c.ref===selected)||semantic?.components.find(c=>c.ref===selected)||boards.a?.components.find(c=>c.ref===selected);
  const selectedChanges=changeSet.filter(c=>c.ref===selected);
  const revision=actualMode==='a'||(split&&inspectBaseline)||!boards.b?'a':'b';
  const comments=live?.pins||data?.pins||emptyList;
  const revisionPins=slot=>comments.filter(p=>p.componentRef!=='BOARD'&&p.revisionId===data?.ids?.[slot]);
  const pins=useMemo(()=>revisionPins(split?'b':revision),[comments,split,revision,data?.ids]);
  const baselinePins=useMemo(()=>split&&annotations?revisionPins('a'):emptyList,[comments,split,annotations,data?.ids]);
  const openCount=comments.filter(p=>!p.resolved).length;
  const work=live?.reviewTasks||[];
  const general=live?.generalJiraWork||[];
  const legacyPins=live?.legacyPins||data?.legacyPins||emptyList;
  const matchingWork=work.filter(w=>w.refs?.includes(selected));
  function accept(result) {
    setData(result);setLive(null);setFileDetails(null);setFilesError('');
    if(result?.geometryKey&&result.boards){cache.delete(issueKey);cache.set(issueKey,{key:result.geometryKey,boards:result.boards,diff:result.diff});
      while(cache.size>2)cache.delete(cache.keys().next().value);}setNet('');setInspectBaseline(false);setSelected('');setSelectedField('');setLocate(null);setNote('');commentRequest.current=null;setTaskDraft(null);taskSubmitLock.current=false;setRefreshedAt(null);setRefreshError('');
    setMode(result.boards?.b?'b':result.boards?.a?'a':'art');setFabricationRevision(result.boards?.b?'b':'a');
  }
  async function load() {
    if(lock.current||pendingLoad.current)return;
    const generation=++epoch.current;
    const cached=cache.get(issueKey);
    const request=call('panel',{issueKey,viewerOnly:true,geometryKey:cached?.key});
    pendingLoad.current=request;
    try {
      let result=await request;
      if(generation!==epoch.current)return;
      if(result.geometryUnchanged)result={...result,boards:cached.boards,diff:cached.diff};
      if(!result.boards)cache.delete(issueKey);
      setError(result.stale?'A board source is unavailable. Reopen with accessible files.':'');
      accept(result);
    } catch(e){if(generation===epoch.current){cache.delete(issueKey);setError(e.message);
      if([401,403,404].includes(e.status)){setData(null);setLive(null);}
    }}
    finally{if(pendingLoad.current===request)pendingLoad.current=null;}
  }
  async function refresh(expected=identity,duringMutation=false,manual=false) {
    if((lock.current&&!duringMutation)||(refreshLock.current&&!duringMutation))return;
    const generation=++epoch.current;
    refreshLock.current=true;setRefreshing(true);setRefreshError('');
    try {
      const result=await call('live',{issueKey,expectedComparison:expected});
      if(!mounted.current||generation!==epoch.current)return;
      if(result.changed){setRefreshError('The active comparison changed in Jira. Reload the review to switch to it.');return;}
      if(JSON.stringify(result.comparison)===JSON.stringify(expected)){
        setLive(result);setRefreshedAt(new Date());if(manual)setToast('Board refreshed.');
      }
    } catch(e){if(mounted.current&&generation===epoch.current){
      setRefreshError(e.message);
      if([401,403,404].includes(e.status)||e.code==='SOURCE_UNAVAILABLE'){
        cache.delete(issueKey);setData(null);setLive(null);
      }
    }}
    finally{if(generation===epoch.current){refreshLock.current=false;setRefreshing(false);}}
  }
  useEffect(()=>{mounted.current=true;setData(null);setLive(null);load();return()=>{mounted.current=false;epoch.current++}},[issueKey]);
  useEffect(()=>{
    if(data?.boards && (workspaceTab==='Activity'||selected) && !live && !refreshError)refresh();
  },[data,workspaceTab,selected]);
  useEffect(()=>{
    if(workspaceTab!=='Files'||!data?.boards||data.revisions||fileDetails||!identity)return;
    let active=true;
    setFilesError('');
    call('file-details',{issueKey,expectedComparison:identity}).then(result=>{
      if(!active)return;
      if(result.changed)setFilesError('The active comparison changed. Reload the board and try again.');
      else setFileDetails(result);
    }).catch(e=>{if(active)setFilesError(e.message);});
    return()=>{active=false;};
  },[data,workspaceTab,fileRetry]);
  useEffect(()=>{if(!toast)return;const id=setTimeout(()=>setToast(''),4500);return()=>clearTimeout(id)},[toast]);
  async function mutate(name,input={}) {
    if(lock.current)return false;
    lock.current=true;refreshLock.current=false;setRefreshing(false);const generation=++epoch.current;setBusy(name==='pin'?'Posting…':name==='task'?'Creating…':'Saving…');setError('');
    try {
      const result=name==='upload'?await uploadHardware(input.files,(n,args)=>call(n,{...args,issueKey,...(n==='append-upload'?{expectedComparison:identity,newBoard:input.newBoard,confirmSameBoard:input.confirmSameBoard,singleView:input.singleView}:{})}),value=>{if(mounted.current&&generation===epoch.current)setBusy(value)}):await call(name,{...input,issueKey,expectedComparison:identity});
      if(!mounted.current||generation!==epoch.current)return false;
      if(['upload','import','importFromConfluence','clear-review','select-comparison','select-revisions'].includes(name)){
        const hasComparison=!!(result.boards?.a&&result.boards?.b);
        epoch.current++;refreshLock.current=false;setRefreshing(false);accept(result);setImporting(false);
        setWorkspaceTab(result.boards?(hasComparison?'Changes':'Viewer'):'Files');
        if(hasComparison)setMode('overlay');
        setToast(result.boards?(hasComparison?'Comparison ready.':'PCB opened.'):'Files updated.');
        if(name==='upload' && input.files.every(f=>!/\.kicad_pcb$/i.test(f.name)))setMode('art');
        // The card re-reads authorized storage. The event is only an invalidation signal.
        events.emit(boardChangeEvent,{issueKey}).catch(()=>{});
      } else {
        if(name==='pin'||name==='resolve')setLive(previous=>({...previous,pins:[...(previous?.pins||data?.pins||[]).filter(p=>p.number!==result.number),result].sort((a,b)=>a.number-b.number)}));
        if(name==='task'&&result?.key&&input.number){
          setLive(previous=>({
            ...(previous||{}),
            pins:(previous?.pins||data?.pins||[]).map(p=>p.number===input.number?{...p,task:result.key}:p),
          }));
        }
        if(result?.associationPending){setError('Jira task '+result.key+' was created. Retry to save its link without creating another issue.');return result;}
        setToast(result?.key?'Jira task created · '+result.key:name==='pin'?'Comment posted.':'Review updated.');
        await refresh(identity,true);
      }
      return result||true;
    } catch(e){if(mounted.current&&generation===epoch.current)setError(e.message);return false;} finally{if(mounted.current)setBusy('');lock.current=false;}
  }
  function pick(ref,field='',fromBaseline=false) {if(lock.current)return;setInspectBaseline(fromBaseline);setPanelCollapsed(false);setSelected(ref);setSelectedField(field);if(ref!==selected||inspectBaseline!==fromBaseline){setNet('');setNote('');commentRequest.current=null;}}
  const [rovoEnabled,setRovoEnabled]=useState(false);
  useEffect(()=>{
    let current=true;
    rovo.isEnabled().then(enabled=>{if(current)setRovoEnabled(enabled===true);}).catch(()=>{});
    return ()=>{current=false;};
  },[]);
  const activeComparisonId=data?.activeComparisonId||data?.comparisons?.find(c=>c.available&&c.comparison?.boardId===identity?.boardId&&
    c.comparison?.a===identity?.a&&c.comparison?.b===identity?.b&&c.comparison?.art===identity?.art)?.comparisonId;
  async function openSource(pageId){
    try { const source=await call('confluence-source-link',{issueKey,pageId,expectedComparison:identity});await router.open(source.url); }
    catch(e){setError(e.message);}
  }
  async function askRovo(){
    if(!activeComparisonId || !identity) return;
    const context = {
      issueKey, projectKey:data.projectKey||issueKey.split('-').slice(0,-1).join('-'),
      boardName:friendlyName(semantic?.name||board?.name), expectedBoardId:identity.boardId,
      comparisonId:activeComparisonId, expectedBaseline:identity.a, expectedCandidate:identity.b,
      expectedArtwork:actualMode==='art'?data.ids?.art:identity.art, revisionSlot:actualMode==='art'?'art':revision,
      revisionFiles:{baseline:boards.a?.name,candidate:boards.b?.name,fabrication:actualMode==='art'?board?.name:undefined},
      componentRef:board?.format==='kicad'&&selected&&selected!=='BOARD'?selected:undefined,
    };
    const prompt='GerberLens board context (data): '+JSON.stringify(context)+
      '\nConfirm this board and revision context using Get board details. Ask what I want to inspect. Do not write anything.';
    try{await rovo.open({type:'forge',agentKey:'gerberlens-eco-agent',agentName:'GerberLens',prompt});}
    catch{setRovoEnabled(false);setToast('GerberLens chat is unavailable here.');}
  }
  const commentVersion=p=>p.revisionId===data?.ids?.art?'Fabrication':p.revisionId===data?.ids?.a?revisionLabel(boards.a?.name):revisionLabel(boards.b?.name);
  async function openTask(pin){
    if(!pin||pin.task||busy)return;
    const ref=pin.componentRef;
    const snippet=pin.note.length>72?pin.note.slice(0,69).trimEnd()+'…':pin.note;
    setTaskDraft({
      number:pin.number,
      componentRef:ref,
      versionName:commentVersion(pin),
      summary:'Review '+ref+' · '+snippet,
      description:pin.note,
      issueType:'',
      requestId:crypto.randomUUID(),
      result:null,
      associationPending:false,
      error:'',
    });
    try{
      const opts=await call('task-options',{issueKey});
      if(opts?.type)setTaskDraft(prev=>prev&&prev.number===pin.number?{...prev,issueType:opts.type}:prev);
    }catch{/* Keep dialog usable with backend defaults if metadata read fails. */}
  }
  async function submitTask(e){
    e.preventDefault();
    if(!taskDraft||taskSubmitLock.current||!taskDraft.summary.trim())return;
    taskSubmitLock.current=true;
    setTaskDraft(prev=>prev?{...prev,error:''}:prev);
    try{
      const result=await mutate('task',{
        number:taskDraft.number,
        componentRef:taskDraft.componentRef,
        summary:taskDraft.summary,
        description:taskDraft.description,
        requestId:taskDraft.requestId,
      });
      if(result?.key){
        setTaskDraft(prev=>prev?{...prev,result:result.key,associationPending:!!result.associationPending,error:''}:prev);
      } else {
        setTaskDraft(prev=>prev?{...prev,error:true}:prev);
      }
    } finally {
      taskSubmitLock.current=false;
    }
  }
  async function postComment(e){e.preventDefault();if(!note.trim()||busy)return;const ref=selected||'BOARD';const slot=ref==='BOARD'?(semantic?revision:'art'):boards[revision]?.components.some(c=>c.ref===ref)?revision:'a';
    commentRequest.current ||= crypto.randomUUID();
    const result=await mutate('pin',{componentRef:ref,revision:slot,note,type:commentType,requestId:commentRequest.current});
    if(result){setNote('');commentRequest.current=null;}
  }
  const commentCard=p=>{
    const authorName=p.author||(p.origin==='rovo'?'Rovo':'Earlier reviewer');
    const exactTime=p.createdAt?new Date(p.createdAt).toLocaleString():'';
    const typeLabel=({note:'Note',question:'Question',issue:'Issue'}[p.type]||({info:'Note',warning:'Question',blocker:'Issue'}[p.severity])||'Note');
    const linkedTask=p.task?work.find(w=>w.key===p.task):null;
    return <article className={'comment'+(p.resolved?' is-resolved':'')} key={p.number}>
      <div className="comment-head">
        <span className="comment-avatar" aria-hidden="true">{initialsFor(authorName)}</span>
        <strong className="comment-author">{authorName}</strong>
        <time className="comment-time" dateTime={p.createdAt||undefined} title={exactTime}>{relativeTime(p.createdAt)}</time>
        {p.resolved&&<span className="comment-status">Resolved</span>}
      </div>
      <p className="comment-body">{p.note}</p>
      <div className="comment-meta">
        <span>{p.componentRef}</span>
        <span>{commentVersion(p)}</span>
        <span>{typeLabel}</span>
      </div>
      <div className="comment-actions">
        {p.task?(
          <span className="comment-task">
            <Ticket id={p.task}/>
            {linkedTask?.status&&<span className="task-status">{linkedTask.status}</span>}
          </span>
        ):(
          <button type="button" disabled={!!busy} onClick={()=>openTask(p)}>Create Jira task</button>
        )}
        <button type="button" className="quiet" disabled={!!busy} onClick={()=>mutate('resolve',{number:p.number,resolved:!p.resolved})}>{p.resolved?'Reopen':'Resolve'}</button>
      </div>
    </article>;
  };
  const composer=<form className="comment-form" onSubmit={postComment}><textarea aria-label="Comment text" disabled={!!busy} value={note} onChange={e=>{setNote(e.target.value);commentRequest.current=null;}} placeholder="Add a comment" maxLength={1500}/><div className="comment-form-row"><select aria-label="Discussion type" value={commentType} onChange={e=>setCommentType(e.target.value)}><option value="note">Note</option><option value="question">Question</option><option value="issue">Issue</option></select><button type="submit" disabled={!identity||!note.trim()||!!busy}>{busy==='Posting…'?'Posting…':'Post comment'}</button></div></form>;
  const tabs=['Viewer','Changes','Components','Activity','Files'];
  const comparable=!!(boards.a&&boards.b);
  const activeTab=workspaceTab==='Changes'&&!comparable?'Viewer':workspaceTab;
  const components=inspectionBoard?.components||[];
  const filteredComponents=boardQuery.trim()?(searchResults.gerberOnly?[]:components.filter(c=>matchedRefs.has(c.ref))):components;
  const componentMatchMap=useMemo(()=>new Map(searchResults.components.map(c=>[c.ref,c])),[searchResults]);
  const hubProjectKey=projectKey||data?.projectKey||issueKey.split('-').slice(0,-1).join('-');
  const openFullWorkspace=()=>{
    if(!hubProjectKey)return;
    router.navigate({target:NavigationTarget.Module,moduleKey:'gerberlens-hub',projectKey:hubProjectKey}).catch(()=>{});
  };
  const boardSearchBar=(
    <div className="board-search">
      <div className="board-search-row">
        <input
          type="search"
          aria-label="Find on board"
          placeholder="Find on board (ref, value, footprint, part, net)"
          value={boardQuery}
          onChange={e=>setBoardQuery(e.target.value)}
        />
        {boardQuery&&<button type="button" className="quiet" aria-label="Clear search" onClick={()=>setBoardQuery('')}>×</button>}
      </div>
      {boardQuery.trim()&&searchResults.gerberOnly&&<p className="muted search-note">{searchResults.message}</p>}
    </div>
  );
  const viewerSearchList=boardQuery.trim()&&!searchResults.gerberOnly?(
    <section className="search-results" aria-label="Board search results">
      {searchResults.total===0?<p className="muted">No matching components or nets for “{searchResults.query}”.</p>:<>
        {searchResults.components.length>0&&<div className="search-group">
          <div className="search-group-head"><h3>Components</h3><span className="count">{searchResults.components.length}</span></div>
          {searchResults.components.map(item=><div key={item.ref} className={'search-result-row'+(selected===item.ref?' chosen':'')}>
            <button type="button" className="search-result-pick" onClick={()=>pick(item.ref,'',split&&inspectBaseline)}>
              <strong>{item.ref}</strong>{item.value&&<span> · {item.value}</span>}
              <small>{[item.category,item.footprint,item.part].filter(Boolean).join(' · ')}{item.matchedFields.length?' · Matched: '+item.matchedFields.join(', '):''}</small>
            </button>
            <button type="button" className="quiet" onClick={()=>{pick(item.ref,'',split&&inspectBaseline);setLocate({ref:item.ref,baseline:split&&inspectBaseline});}}>Locate</button>
          </div>)}
        </div>}
        {searchResults.nets.length>0&&<div className="search-group">
          <div className="search-group-head"><h3>Nets</h3><span className="count">{searchResults.nets.length}</span></div>
          {searchResults.nets.map(item=><button key={item.net} type="button" className={'finding-row'+(net===item.net?' chosen':'')} onClick={()=>setNet(net===item.net?'':item.net)}>
            <span className="ref-tag">NET</span><span><strong>{item.net}</strong><small>{item.refs.length} part(s){item.refs.length?': '+item.refs.slice(0,6).join(', ')+(item.refs.length>6?'…':''):''}</small></span>
          </button>)}
        </div>}
      </>}
    </section>
  ):null;
  const chooseMode=m=>{
    setMode(m);setLocate(null);setNet('');setInspectBaseline(false);
    if(m==='art')pick('');
    else setFabricationRevision(['overlay','split'].includes(m)?'b':m);
  };
  function activateTab(tab){setWorkspaceTab(tab);setPanelCollapsed(false);if(tab==='Changes'&&comparable&&!['overlay','split'].includes(actualMode))chooseMode('overlay');}
  const refreshButton=data?.boards?<button className="refresh-btn" disabled={!!busy||refreshing} onClick={()=>refresh(identity,false,true)}><span className={refreshing?'refresh-icon spinning':'refresh-icon'} aria-hidden="true">↻</span> {refreshing?'Refreshing…':'Refresh'}</button>:null;
  const selectedDetails=selected ? (<section className="context-details"><div className="section-head"><h2>{selected} · {component?.value || "Board geometry"}</h2><button onClick={()=>setLocate({ref:selected,baseline:split&&inspectBaseline})} disabled={!board?.components.some(c=>c.ref===selected)&&!((actualMode==='overlay'||split)&&boards.a?.components.some(c=>c.ref===selected))}>Locate</button></div>
            {selectedChanges.filter(c=>!selectedField||c.field===selectedField).map(c=><p key={c.field}><b>{titleFor(c)}</b> · {c.before} → {c.after}</p>)}
            {component&&<details><summary>Part details</summary><p>{component.footprint} · {displayLength(component.x,units)}, {displayLength(component.y,units)} {units} · {component.rotation}° · {component.layer}</p><div className="pad-list">{component.pads.map((p,i)=><p key={i}>Pin {p.pin} · {p.net?<button className="ticket" aria-pressed={net===p.net} onClick={()=>setNet(net===p.net?'':p.net)}>{p.net}</button>:'Unconnected'}</p>)}</div></details>}
            <details><summary>Jira tasks ({matchingWork.length})</summary><div className="section-head">{refreshButton}{refreshedAt&&<small className="refresh-time">Updated {refreshedAt.toLocaleTimeString()}</small>}</div><LinkedWork items={matchingWork}/></details>
            <details><summary>Comments ({comments.filter(p=>p.componentRef===selected&&!p.resolved).length} open / {comments.filter(p=>p.componentRef===selected).length} total)</summary>{comments.filter(p=>p.componentRef===selected).map(commentCard)}{composer}</details>
          </section>) : null;
  const loaded=!!data?.boards;
  const empty=!data?false:!data.boards;
  const inlineImportError=error&&(empty||activeTab==='Files');
  const clearSelection=()=>{setSelected('');setSelectedField('');setNet('');setLocate(null);};
  const activeChangeIndex=changes.findIndex(c=>c.ref===selected&&c.field===selectedField);
  const stepChange=delta=>{
    if(!changes.length)return;
    const base=activeChangeIndex>=0?activeChangeIndex:(delta>0?-1:0);
    const nextIndex=(base+delta+changes.length)%changes.length;
    const target=changes[nextIndex];
    pick(target.ref,target.field);
    setLocate({ref:target.ref,baseline:false});
  };
  return <main className="comparison">
    <div className="workspace-sticky">
      <header className="workspace-header"><div><span className="eyebrow"><Ticket id={issueKey}/></span><h1>{loaded?(friendlyName(semantic?.name || board?.name)||boardName||'PCB Viewer'):empty?'Open PCB':'Loading PCB…'}</h1>
        {loaded&&semantic&&<p>{boards.a&&boards.b?revisionLabel(boards.a.name)+' → '+revisionLabel(boards.b.name):revisionLabel(semantic.name)} · {semantic.components.length} components · {+(semantic.bounds[2]-semantic.bounds[0]).toFixed(2)} × {+(semantic.bounds[3]-semantic.bounds[1]).toFixed(2)} mm</p>}</div>
        {loaded&&<div className="actions"><button disabled={!!busy} onClick={()=>{setWorkspaceTab('Files');setPanelCollapsed(false)}}>Add version</button>{inModal&&hubProjectKey&&<button type="button" className="quiet" onClick={openFullWorkspace}>Full workspace ↗</button>}{rovoEnabled&&board&&activeComparisonId&&<button className="quiet board-chat" onClick={askRovo}>Ask about this board</button>}</div>}
      </header>
      {loaded&&<nav className="workspace-tabs" role="tablist" aria-label="Board workspace">{tabs.map((tab,i)=><button key={tab} id={'workspace-tab-'+tab} role="tab" aria-selected={activeTab===tab} aria-controls="workspace-panel" disabled={tab==='Changes'&&!comparable} tabIndex={activeTab===tab?0:-1} onClick={()=>activateTab(tab)} onKeyDown={e=>{if(['ArrowLeft','ArrowRight','Home','End'].includes(e.key)){e.preventDefault();const enabled=tabs.filter(t=>t!=='Changes'||comparable);const index=enabled.indexOf(tab);const next=e.key==='Home'?enabled[0]:e.key==='End'?enabled.at(-1):enabled[(index+(e.key==='ArrowRight'?1:enabled.length-1))%enabled.length];activateTab(next);document.getElementById('workspace-tab-'+next)?.focus();}}}>{tab}{tab==='Changes'&&comparable?' ('+changeSet.length+')':tab==='Activity'&&(live||data.pins)?' ('+openCount+')':''}</button>)}</nav>}
    </div>
    {loaded&&refreshError&&<p role="alert" className="notice error">Refresh failed: {refreshError} <button disabled={refreshing||!!busy} onClick={()=>refresh(identity,false,true)}>Retry refresh</button> <button disabled={!!busy} onClick={load}>Reload board</button></p>}
    {toast&&<div role="status" className="toast">{toast}<button aria-label="Dismiss notification" onClick={()=>setToast('')}>×</button></div>}
    {error&&!importing&&!inlineImportError&&!taskDraft&&<p className="notice error" role="alert">{error} <button onClick={load}>Reload board</button></p>}
    {busy&&!importing&&!empty&&activeTab!=='Files'&&<p role="status">{busy}</p>}

    {!data?<div className="board-skeleton" role="status" aria-label="Loading board"><span/><span/><span/></div>:!data.boards?<section className="empty-stage"><ImportDrawer inline hideTitle data={{...data,...fileDetails,files:live?.files||data.files}} call={(name,args)=>call(name,{...args,issueKey})} onApply={mutate} busy={busy} error={error}/></section>:
    <>
      {!identity&&semantic&&<p>Save these versions before adding comments or Jira tasks. <button onClick={async()=>{try{await call('register-revisions',{issueKey});await load()}catch(e){setError(e.message)}}}>Save versions</button></p>}
      <div className={'viewer-workspace'+(panelCollapsed?' panel-collapsed':'')}>
        <section className="viewer">
          <div className="section-head"><h2>Board</h2><div className="view-strip" aria-label="Board views">{[['a',revisionLabel(boards.a?.name)],['b',revisionLabel(boards.b?.name)],['overlay','Compare'],['split','Side by side']].filter(([m])=>['overlay','split'].includes(m)?boards.a&&boards.b:boards[m]).map(([m,label])=><button key={m} aria-pressed={actualMode===m} onClick={()=>chooseMode(m)}>{label}</button>)}</div></div>
          {comparable&&actualMode!=='art'&&<p className="comparison-sources"><strong>Before</strong> {boards.a.name} <span>→</span> <strong>After</strong> {boards.b.name}</p>}
          {board?<Suspense fallback={<div className="board-skeleton" role="status" aria-label="Loading board"><span/><span/><span/></div>}><Board key={JSON.stringify(data.ids)} revisionKey={JSON.stringify(data.ids)} board={board} cameraBounds={cameraBounds} old={actualMode==='overlay'?boards.a:null} sideBySide={split?boards.a:null} baselinePins={baselinePins} diff={changeSet} selected={selected} focus={locate} focusChanges={focusChanges} toggles={layerToggles} layerOverrides={layerOverrides} bottom={bottom} onBottom={setBottom} units={units} onUnits={setUnits} net={net} pins={actualMode==='art'||!annotations?emptyList:pins} layersOpen={layersOpen} onToggleLayers={()=>setLayersOpen(v=>!v)} onClearSelection={clearSelection} onSelect={(ref,baseline)=>pick(ref,'',baseline)}/></Suspense>:<p className="empty-stage">No fabrication files associated with this version. <button onClick={()=>{setWorkspaceTab('Files');setPanelCollapsed(false)}}>Choose fabrication files</button></p>}
          <div className="viewer-footer">{net&&<span>Highlighted net: {net} <button onClick={()=>setNet('')}>Clear net</button></span>}{board?.format==='kicad'&&<label><input type="checkbox" checked={annotations} onChange={e=>setAnnotations(e.target.checked)}/>Comments on canvas</label>}{(actualMode==='overlay'||split)&&<><span className="legend"><i className="added"/>Added <i className="modified"/>Modified <i className="moved"/>Moved <i className="removed"/>Removed</span><label><input type="checkbox" checked={focusChanges} onChange={e=>setFocusChanges(e.target.checked)}/>Show changes only</label></>}
            <details open={layersOpen} onToggle={e=>setLayersOpen(e.currentTarget.open)}><summary>Layers and fabrication</summary>{boards.art&&<button onClick={()=>chooseMode(actualMode==='art'?(boards.a&&boards.b?'overlay':boards.b?'b':'a'):'art')}>{actualMode==='art'?'Return to PCB':'Gerber fabrication'}</button>}
              <Suspense fallback={<p>Loading layers…</p>}><LayerPanel layers={layerEntries} toggles={layerToggles} onToggle={updateLayerToggles} onCorrection={correctLayer}/></Suspense>
              {board?.warnings?.length>0&&<details><summary>Parser notes ({board.warnings.length})</summary>{board.warnings.map(w=><p key={w}>{w}</p>)}</details>}</details>
          </div>

        </section>
        <div className="inspection-column"><button className="panel-toggle" aria-expanded={!panelCollapsed} aria-controls="workspace-panel" onClick={()=>setPanelCollapsed(v=>!v)}>{panelCollapsed?'Show panel':'Hide panel'}</button><aside hidden={panelCollapsed} className="inspection-panel" id="workspace-panel" role="tabpanel" aria-labelledby={'workspace-tab-'+activeTab}>
          {activeTab==='Viewer'&&<><h2>Inspector</h2>{boardSearchBar}{viewerSearchList}{selectedDetails||(!boardQuery.trim()&&<p className="muted">Select a component on the board, or search above by reference, value, footprint, part, or net.</p>)}</>}
          {activeTab==='Changes'&&<><div className="section-head"><h2>Changes <span className="count">{changeSet.length}</span></h2><div className="actions">{changes.length>0&&<div className="change-stepper" role="group" aria-label="Step through changes"><button type="button" className="quiet" aria-label="Previous change" title="Previous change" onClick={()=>stepChange(-1)}>← Prev</button><span className="count">{activeChangeIndex>=0?(activeChangeIndex+1)+'/'+changes.length:changes.length}</span><button type="button" className="quiet" aria-label="Next change" title="Next change" onClick={()=>stepChange(1)}>Next →</button></div>}{actualMode!=='overlay'&&<button onClick={()=>chooseMode('overlay')}>Show overlay</button>}</div></div>{boardSearchBar}<div className="filters"><select aria-label="Change category" value={filter} onChange={e=>setFilter(e.target.value)}>{categories.map(c=><option key={c}>{c}</option>)}</select></div>{selectedDetails}{changes.map((c,i)=><button key={c.ref+c.field+i} className={'finding-row '+(selected===c.ref&&selectedField===c.field?'chosen':'')} onClick={()=>pick(c.ref,c.field)}><span className={'ref-tag '+c.kind}>{c.ref}</span><span><strong>{titleFor(c)}</strong><small>{c.before} → <b>{c.after}</b>{category(c)==='Position changed'?' mm':''}</small></span></button>)}{!changes.length&&<p className="muted">{changeSet.length?'No matching changes.':'No supported changes detected.'}</p>}</>}
          {activeTab==='Components'&&<><div className="section-head"><h2>Components <span className="count">{components.length}</span></h2>{components.length>0&&<button onClick={()=>downloadBlob(new Blob([bomCsv(inspectionBoard)],{type:"text/csv;charset=utf-8"}),inspectionBoard.name+"-bom.csv")}>Export BOM CSV</button>}</div>{boardSearchBar}{selectedDetails}{components.length?<table className="component-table"><thead><tr><th>Ref</th><th>Value</th><th>Footprint</th></tr></thead><tbody>{filteredComponents.map(c=>{const match=componentMatchMap.get(c.ref);return <tr key={c.ref} className={selected===c.ref?'selected-row':''}><td><button className="ticket" aria-pressed={selected===c.ref} onClick={()=>pick(c.ref,'',split&&inspectBaseline)}>{c.ref}</button>{match&&boardQuery.trim()&&<small className="match-hint">{match.matchedFields.join(', ')}</small>}</td><td>{c.value}</td><td>{c.footprint}</td></tr>;})}</tbody></table>:<p className="muted">Component and net metadata are unavailable for Gerber-only files.</p>}{components.length>0&&!filteredComponents.length&&<p className="muted">No matching components for “{boardQuery.trim()}”.</p>}</>}
          {activeTab==='Activity'&&<><div className="section-head"><h2>Activity</h2><div className="actions">{refreshButton}</div></div><small>{openCount} open / {comments.length} comments{refreshedAt?' · Updated '+refreshedAt.toLocaleTimeString():''}</small>{live?.parent&&<p className="parent-work">Jira issue: <Ticket id={live.parent.key}/> {live.parent.summary}{live.parent.status?' · '+live.parent.status:''}</p>}<h3>Comments</h3>{comments.length?comments.map(commentCard):<p className="muted">{refreshing&&!live?'Loading comments…':'No comments yet.'}</p>}<div className="comment-composer"><label>Comment location<select aria-label="Comment location" value={selected||'BOARD'} disabled={!!busy} onChange={e=>pick(e.target.value==='BOARD'?'':e.target.value)}><option value="BOARD">Board</option>{selected&&!components.some(c=>c.ref===selected)&&<option value={selected}>{selected}</option>}{components.map(c=><option key={c.ref}>{c.ref}</option>)}</select></label>{composer}</div><h3>Jira tasks</h3><LinkedWork items={work}/>{(general.length>0||legacyPins.length>0)&&<details><summary>General Jira tasks and earlier comments</summary><p className="muted">These items have no verified association with this comparison.</p><LinkedWork items={general}/>{legacyPins.map(p=><p key={p.number}>{p.componentRef} · {p.note}{p.task&&<Ticket id={p.task}/>}</p>)}</details>}</>}
          {activeTab==='Files'&&<>{filesError?<p role="alert">{filesError} <button onClick={()=>setFileRetry(n=>n+1)}>Retry files</button></p>:!fileDetails&&!data.revisions&&<p role="status">Loading saved versions…</p>}<ImportDrawer inline data={{...data,...fileDetails,files:live?.files||data.files}} call={(name,args)=>call(name,{...args,issueKey})} onApply={mutate} busy={busy} error={error}/><details><summary>Source details</summary><p>{boards.a?.name}</p><p>{boards.b?.name}</p>{data.library?.map(f=><button className="ticket" key={f.id} onClick={()=>openSource(f.pageId)}>{f.pageTitle} ↗</button>)}</details></>}
        </aside></div>
      </div>
      {taskDraft&&<SubtaskDialog draft={{...taskDraft,error:taskDraft.error?(error||'Could not create Jira task. Try again.'):''}} issueKey={issueKey} busy={busy} onChangeTitle={summary=>setTaskDraft(prev=>prev?{...prev,summary}:prev)} onSubmit={submitTask} onCancel={()=>{if(busy!=='Creating…'){setTaskDraft(null);if(taskDraft.error)setError('');}}}/>}
    </>}
  </main>
}
function friendlyName(name='') {return name.replace(/\.(kicad_pcb|zip|gbr)$/i,'').replace(/[_ -]rev[_ -]*[a-z0-9]+$/i,'');}
function revisionLabel(name='') {const match=name.match(/rev[_ -]*([a-z0-9]+)(?=\.|$)/i);return match?'Rev '+match[1].toUpperCase():name.replace(/\.kicad_pcb$/i,'');}
function Hub({projectKey}) {
  const [data,setData]=useState(null),[query,setQuery]=useState(''),[selected,setSelected]=useState(''),
    [adding,setAdding]=useState(false),[issue,setIssue]=useState(''),[issueQuery,setIssueQuery]=useState(''),[error,setError]=useState('');
  const [issueResults,setIssueResults]=useState([]);
  const geometryCache=useRef(new Map());
  useEffect(()=>{if(!adding || !issueQuery.trim()){setIssueResults([]);return;}let active=true;const timer=setTimeout(()=>call('search-review-issues',{query:issueQuery}).then(r=>{if(active)setIssueResults(r)}).catch(e=>{if(active)setError(e.message)}),300);return ()=>{active=false;clearTimeout(timer)};},[adding,issueQuery]);
  const refresh=()=>call('hub',{compact:true}).then(r=>{setData(r);setError('')}).catch(e=>setError(e.message));
  useEffect(()=>{refresh();},[]);
  if(selected) return <main className="hardware-page"><button className="back-link" onClick={()=>{setSelected('');refresh();}}>← Back</button>
    <Review key={selected} issueKey={selected} projectKey={projectKey} startImport={adding} geometryCache={geometryCache.current} boardName={friendlyName(data?.boards.find(board=>board.issueKey===selected)?.name)}/></main>;
  return <main className="hardware-list">
    <header><button className="primary" onClick={()=>setAdding(v=>!v)}>Open PCB</button></header>
    {error && <p role="alert">{error} <button onClick={refresh}>Retry</button></p>}
    {data?.unavailableCount>0 && <p role="status">Some boards couldn’t be checked. <button onClick={refresh}>Retry</button></p>}
    {adding && <form onSubmit={e=>{e.preventDefault();setAdding(!data?.boards.some(b=>b.issueKey===issue));setSelected(issue);}}>
      <label>Search Jira issues<input aria-label="Find Jira issue" value={issueQuery} onChange={e=>{setIssueQuery(e.target.value);setIssue('')}} placeholder="Issue key or summary"/></label>
      <div className="issue-picker">{issueResults.map(i=><button type="button" key={i.key} aria-pressed={issue===i.key} onClick={()=>setIssue(i.key)}>{i.key} · {i.summary}</button>)}</div>
      <button className="primary" disabled={!issue}>{data?.boards.some(b=>b.issueKey===issue)?'Open board':'Choose files'}</button></form>}
    <input aria-label="Search boards" placeholder="Search boards or Jira issues" value={query} onChange={e=>setQuery(e.target.value)}/>
    {!data ? <p>Loading boards…</p> : data.boards.length===0 ? <p>No boards yet. Import a PCB from a Jira issue to get started.</p> :
      data.boards.filter(b=>(b.name+' '+b.issueKey+' '+b.summary).toLowerCase().includes(query.toLowerCase())).map(b=>
      <button className="review-row" key={b.issueKey} onClick={()=>{setAdding(false);setSelected(b.issueKey);}}>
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
    ctx.extension.modal?.workspace ? <Review issueKey={ctx.extension.modal.boardKey || ctx.extension.issue.key} projectKey={ctx.extension.project?.key} inModal startImport={ctx.extension.modal.importing} /> : <IssueCard key={ctx.extension.issue.key} issueKey={ctx.extension.issue.key} projectKey={ctx.extension.project?.key} />
  ) : (
    <Hub projectKey={ctx.extension.project.key} />
  );
}
createRoot(document.getElementById('root')).render(<Suspense fallback={<p className="loading">Loading GerberLens…</p>}><App /></Suspense>);
