import React, { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { events, router, rovo, NavigationTarget } from '@forge/bridge';
import { jiraPath } from '../../../src/navigation.mjs';
import { availableLayers, artworkId, artworkName } from './viewer-layers.mjs';
import { displayLength, identityAlignment, transformPoint, transformedBounds, unionBounds } from './viewer-geometry.mjs';
import { hasLayerGeometry } from './pcb-geometry.mjs';
import { componentCategory } from './component-category.mjs';
import { searchBoard } from './value-search.mjs';
import { uploadHardware } from './upload';
import { boardChangeEvent, call, Ticket, friendlyName, revisionLabel } from './review-api';
import Assembly,{Stackup} from './Assembly';
import { WorkspaceFrame, WorkspaceNavigation } from './WorkspaceFrame';
import { ViewerInspector, ComparisonInspector, BomInspector } from './WorkspacePanels';

const Board3D=lazy(()=>import('./Board3D'));
const DocumentViewer=lazy(()=>import('./DocumentViewer'));
const Board = lazy(() => import('./Board'));
const GeometryControls=lazy(()=>import('./GeometryControls'));
const LayerPanel = lazy(() => import('./LayerPanel'));
const ImportDrawer = lazy(() => import('./ImportDrawer'));
const emptyList = Object.freeze([]);
const emptyMap = Object.freeze({});

const PREFS_KEY = 'gerberlens.viewerPrefs.v1';
const defaultPrefs = { layers: {}, artworkVisibility: {}, bottom: false, units: 'mm', annotations: true, corrections: {}, appearance: {} };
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
      appearance: parsed.appearance && typeof parsed.appearance === 'object' ? parsed.appearance : {},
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
export default function ReviewWorkspace({issueKey,projectKey='',inModal=false,boardName,geometryCache}) {
  const localGeometry=useRef(new Map());
  const cache=geometryCache||localGeometry.current;
  const pendingLoad=useRef(null);
  const [workspaceTab,setWorkspaceTab]=useState('Changes'),[boardQuery,setBoardQuery]=useState(''),[panelCollapsed,setPanelCollapsed]=useState(false);
  const [data,setData]=useState(null),[live,setLive]=useState(null),[error,setError]=useState(''),
    [busy,setBusy]=useState(''),[toast,setToast]=useState(''),
    [mode,setMode]=useState('b'),[fabricationRevision,setFabricationRevision]=useState('b'),[filter,setFilter]=useState('All changes'),
    [selected,setSelected]=useState(''),[inspectBaseline,setInspectBaseline]=useState(false),[selectedField,setSelectedField]=useState(''),[locate,setLocate]=useState(null),
    [focusChanges,setFocusChanges]=useState(false),[layers,setLayers]=useState(()=>({...viewerPreferences.layers})),
    [note,setNote]=useState(''),[commentType,setCommentType]=useState('note');
  const [refreshing,setRefreshing]=useState(false),[refreshedAt,setRefreshedAt]=useState(null),[refreshError,setRefreshError]=useState(''),[taskDraft,setTaskDraft]=useState(null);
  const refreshLock=useRef(false),commentRequest=useRef(null),taskSubmitLock=useRef(false);
  const [bottom,setBottom]=useState(viewerPreferences.bottom),[units,setUnits]=useState(viewerPreferences.units),[annotations,setAnnotations]=useState(viewerPreferences.annotations),[net,setNet]=useState(''),[corrections,setCorrections]=useState(viewerPreferences.corrections);
  const [artworkVisibility,setArtworkVisibility]=useState(viewerPreferences.artworkVisibility);
  const [layersOpen,setLayersOpen]=useState(false);
  const [documents,setDocuments]=useState([]),[documentError,setDocumentError]=useState('');
  async function openDocuments(event){
    const files=Array.from(event.target.files||[]);event.target.value='';setDocumentError('');
    if(files.length>20||files.reduce((sum,file)=>sum+file.size,0)>16*1024*1024){setDocumentError('Choose up to 20 local design documents totalling 16 MiB.');return;}
    try{const {parseKiCadDocument}=await import('../../../src/pcb/design-documents.mjs');const parsed=[];for(const file of files){if(file.size>8*1024*1024)throw Error(file.name+' exceeds 8 MiB.');parsed.push(parseKiCadDocument(file.name,await file.text()));}setDocuments(parsed);setWorkspaceTab('Documents');}
    catch(e){setDocumentError(e.message);}
  }
  const [appearance,setAppearance]=useState(viewerPreferences.appearance);
  const [alignment,setAlignment]=useState(identityAlignment),[geometryLayer,setGeometryLayer]=useState(''),[xorResult,setXorResult]=useState(null);
  const [gerberPair,setGerberPair]=useState(['','']),[gerberMode,setGerberMode]=useState('overlay'),[selectedPin,setSelectedPin]=useState('');
  const [compareGerber,setCompareGerber]=useState(false);
  useEffect(()=>{const next={layers,artworkVisibility,bottom,units,annotations,corrections,appearance};Object.assign(viewerPreferences,next);saveViewerPreferences(next);},[layers,artworkVisibility,bottom,units,annotations,corrections,appearance]);
  const lock=useRef(false), epoch=useRef(0), mounted=useRef(true);
  const identity=data?.boardId?{boardId:data.boardId,a:data.ids?.a||null,b:data.ids?.b||null,...(!data.ids?.a&&!data.ids?.b&&data.ids?.art?{art:data.ids.art}:{})}:undefined;
  const boards=data?.boards || emptyMap, changeSet=data?.diff || emptyList;
  const actualMode=['overlay','split','xor'].includes(mode) && !(boards.a&&boards.b)?(boards.b?'b':boards.a?'a':'art'):mode;
  const semantic=boards.b||boards.a;
  const artworkAvailable=boards.art && (!semantic || (data.fabrication?.boardId===data.boardId && data.fabrication?.artifact===data.ids.art && data.ids?.[fabricationRevision]===data.fabrication?.revision));
  const split=actualMode==='split';
  const board=actualMode==='overlay'||actualMode==='xor'||split?boards.b:boards[actualMode];
  const artifactKey=JSON.stringify(data?.ids?.art || null);
  const layerOverrides=corrections[artifactKey]||emptyMap;
  const layerToggles=actualMode==='art'?(artworkVisibility[artifactKey]||emptyMap):layers;
  const updateLayerToggles=update=>{
    if(actualMode==='art')setArtworkVisibility(prev=>({...prev,[artifactKey]:update(prev[artifactKey]||{})}));
    else setLayers(update);
  };
  const layerEntries=availableLayers(board,actualMode==='overlay'||actualMode==='xor'||split?boards.a:null,layerOverrides);
  const cameraBounds=useMemo(()=>board?.format==='kicad'&&boards.a&&boards.b?boards.a.bounds.map((n,i)=>i<2?Math.min(n,boards.b.bounds[i]):Math.max(n,boards.b.bounds[i])):board?.bounds,[board,boards.a,boards.b]);
  const fabricationLayers=boards.art?.layers||emptyList;
  const gerberSources=useMemo(()=>fabricationLayers.map((layer,index)=>({
    name:artworkName(layer),format:'gerber',components:[],graphics:[],bounds:layer.bounds,
    layers:[{...layer,viewerId:artworkId(layer,index)}],warnings:layer.warnings||[]
  })),[fabricationLayers]);
  const pairedGerber=actualMode==='art'&&compareGerber&&gerberPair.every(id=>id!=='')&&gerberPair[0]!==gerberPair[1];
  const compareOlder=pairedGerber?gerberSources[Number(gerberPair[0])]:boards.a;
  const compareNewer=pairedGerber?gerberSources[Number(gerberPair[1])]:boards.b;
  const displayMode=pairedGerber?gerberMode:actualMode;
  const isXor=displayMode==='xor';
  const displayBoard=pairedGerber?(displayMode==='a'?compareOlder:compareNewer):board;
  const displayOld=displayMode==='overlay'?compareOlder:null;
  const displaySplit=displayMode==='split'?compareOlder:null;
  const compareBounds=useMemo(()=>((compareOlder&&compareNewer&&actualMode!=='art')||pairedGerber)?
    unionBounds(transformedBounds(compareOlder.bounds,alignment),compareNewer.bounds):cameraBounds,
    [compareOlder,compareNewer,actualMode,pairedGerber,alignment,cameraBounds]);
  const geometryLayers=useMemo(()=>pairedGerber?[{id:'pair',label:compareOlder.name+' / '+compareNewer.name,older:compareOlder.layers[0],newer:compareNewer.layers[0]}]:
    compareOlder&&compareNewer?availableLayers(compareNewer,compareOlder).filter(layer=>hasLayerGeometry(compareNewer,layer.kind)||hasLayerGeometry(compareOlder,layer.kind)).map(layer=>({id:layer.id,label:layer.label,older:layer.kind,newer:layer.kind})):[],
    [compareOlder,compareNewer,pairedGerber]);
  const layerAppearance=actualMode==='art'?(appearance[artifactKey]||emptyMap):(appearance.pcb||emptyMap);
  const updateAppearance=update=>setAppearance(previous=>{const key=actualMode==='art'?artifactKey:'pcb';return {...previous,[key]:update(previous[key]||{})};});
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
    setData(result);setLive(null);setDocuments([]);setAlignment(identityAlignment);setGeometryLayer('');setXorResult(null);setGerberPair(['','']);setCompareGerber(false);setSelectedPin('');
    if(result?.geometryKey&&result.boards){cache.delete(issueKey);cache.set(issueKey,{key:result.geometryKey,boards:result.boards,diff:result.diff});
      while(cache.size>2)cache.delete(cache.keys().next().value);}setNet('');setInspectBaseline(false);setSelected('');setSelectedField('');setLocate(null);setNote('');commentRequest.current=null;setTaskDraft(null);taskSubmitLock.current=false;setRefreshedAt(null);setRefreshError('');
    setMode(result.boards?.a&&result.boards?.b?'overlay':result.boards?.b?'b':result.boards?.a?'a':'art');
    setWorkspaceTab(result.boards?.a&&result.boards?.b?'Changes':result.boards?'Viewer':'Files');setFabricationRevision(result.boards?.b?'b':'a');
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
  useEffect(()=>{if(!toast)return;const id=setTimeout(()=>setToast(''),4500);return()=>clearTimeout(id)},[toast]);
  async function mutate(name,input={}) {
    if(lock.current)return false;
    lock.current=true;refreshLock.current=false;setRefreshing(false);const generation=++epoch.current;setBusy(name==='pin'?'Posting…':name==='task'?'Creating…':'Saving…');setError('');
    try {
      const result=name==='upload'?await uploadHardware(input.files,(n,args)=>call(n,{...args,issueKey,...(n==='append-upload'?{expectedComparison:identity,newBoard:input.newBoard,confirmSameBoard:input.confirmSameBoard,singleView:input.singleView}:{})}),value=>{if(mounted.current&&generation===epoch.current)setBusy(value)}):await call(name,{...input,issueKey,expectedComparison:identity});
      if(!mounted.current||generation!==epoch.current)return false;
      if(['upload','import','importFromConfluence','clear-review','select-comparison','select-revisions'].includes(name)){
        const hasComparison=!!(result.boards?.a&&result.boards?.b);
        epoch.current++;refreshLock.current=false;setRefreshing(false);accept(result);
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
  function pick(ref,field='',fromBaseline=false) {if(lock.current)return;setInspectBaseline(fromBaseline);setPanelCollapsed(false);setSelected(ref);setSelectedPin('');setSelectedField(field);if(ref!==selected||inspectBaseline!==fromBaseline){setNet('');setNote('');commentRequest.current=null;}}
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
  async function askRovo(action="Confirm this board and revision context using Get board details. Ask what I want to inspect."){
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
      '\n'+action+' Answer concisely with exact board evidence and source links; acknowledge unknowns. Do not write anything.';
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
  const comparable=!!(boards.a&&boards.b);
  const tabs=[{id:'Viewer',label:'PCB Viewer'}, ...(comparable?[{id:'Changes',label:'PCB Compare'}]:[]), ...(semantic?[{id:'3D',label:'3D Viewer'},{id:'Components',label:'BOM'}]:[]), ...(documents.length?[{id:'Documents',label:'Schematic & design files'}]:[]), ...(boards.art?[{id:'Manufacturing',label:'Manufacturing'}]:[]), {id:'Activity',label:'Activity'}, {id:'Files',label:'Sources'}];
  const activeTab=tabs.some(t=>t.id===workspaceTab)?workspaceTab:'Viewer';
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
    if(m==='art'||(['a','b'].includes(m)&&selected&&!boards[m]?.components.some(c=>c.ref===selected)))pick('');
    if(m!=='art')setFabricationRevision(['overlay','split','xor'].includes(m)?'b':m);
  };
  function activateTab(tab){
    setWorkspaceTab(tab);setPanelCollapsed(false);
    if(tab==='Manufacturing'||activeTab==='Manufacturing'){setAlignment(identityAlignment);setXorResult(null);setGeometryLayer('');}
    if(tab==='Changes'&&comparable)chooseMode('overlay');
    else if(tab==='Manufacturing'){chooseMode('art');setLayersOpen(true);}
    else if(tab==='Viewer'||tab==='Components'||tab==='3D'||tab==='Documents')chooseMode(boards.b?'b':boards.a?'a':'art');
  }
  const refreshButton=data?.boards?<button className="refresh-btn" disabled={!!busy||refreshing} onClick={()=>refresh(identity,false,true)}><span className={refreshing?'refresh-icon spinning':'refresh-icon'} aria-hidden="true">↻</span> {refreshing?'Refreshing…':'Refresh'}</button>:null;
  const selectedDetails=selected ? (<section className="context-details"><div className="section-head"><h2>{selected} · {component?.value || "Board geometry"}</h2><button onClick={()=>setLocate({ref:selected,baseline:split&&inspectBaseline})} disabled={!board?.components.some(c=>c.ref===selected)&&!((actualMode==='overlay'||split)&&boards.a?.components.some(c=>c.ref===selected))}>Locate</button></div>
            {selectedChanges.filter(c=>!selectedField||c.field===selectedField).map(c=><p key={c.field}><b>{titleFor(c)}</b> · {c.before} → {c.after}</p>)}
            {component&&<details open={selectedPin?true:undefined}><summary>Part details</summary><p>{component.footprint} · {displayLength(component.x,units)}, {displayLength(component.y,units)} {units} · {component.rotation}° · {component.layer}</p><div className="pad-list">{component.pads.map((p,i)=><p key={i} className={selectedPin===p.pin?'selected-pad':''}><button type="button" aria-pressed={selectedPin===p.pin} onClick={()=>{setSelectedPin(p.pin);setNet(p.net||'');setLocate({point:(actualMode==='a'||split&&inspectBaseline)?transformPoint([p.x,p.y],alignment):[p.x,p.y]});}}>Pin {p.pin||'—'}</button> · Pad {p.shape} {p.w} × {p.h} mm · X {displayLength(p.x,units)}, Y {displayLength(p.y,units)} {units} {p.drill>0&&' · Drill '+p.drill+' mm'} · {p.net?<button className="ticket" aria-pressed={net===p.net} onClick={()=>setNet(net===p.net?'':p.net)}>{p.net}</button>:'Unconnected'}</p>)}</div></details>}
            <details><summary>Jira tasks ({matchingWork.length})</summary><div className="section-head">{refreshButton}{refreshedAt&&<small className="refresh-time">Updated {refreshedAt.toLocaleTimeString()}</small>}</div><LinkedWork items={matchingWork}/></details>
            <details><summary>Comments ({comments.filter(p=>p.componentRef===selected&&!p.resolved).length} open / {comments.filter(p=>p.componentRef===selected).length} total)</summary>{comments.filter(p=>p.componentRef===selected).map(commentCard)}{composer}</details>
          </section>) : null;
  const loaded=!!data?.boards;
  const empty=!data?false:!data.boards;
  const inlineImportError=error&&empty;
  const clearSelection=()=>{setSelectedPin('');setSelected('');setSelectedField('');setNet('');setLocate(null);};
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
        {loaded&&semantic&&<p>{comparable?'2 PCB files':revisionLabel(semantic.name)} · {semantic.components.length} components · {+(semantic.bounds[2]-semantic.bounds[0]).toFixed(2)} × {+(semantic.bounds[3]-semantic.bounds[1]).toFixed(2)} mm</p>}</div>
        {loaded&&<div className="actions">{inModal&&hubProjectKey&&<button type="button" className="quiet" onClick={openFullWorkspace}>Full workspace ↗</button>}{rovoEnabled&&board&&activeComparisonId&&<button className="quiet board-chat" onClick={()=>askRovo()}>Ask about this board</button>}</div>}
      </header>
      {loaded&&<WorkspaceNavigation tabs={tabs} active={activeTab} onSelect={activateTab}/>}
    </div>
    {loaded&&refreshError&&<p role="alert" className="notice error">Refresh failed: {refreshError} <button disabled={refreshing||!!busy} onClick={()=>refresh(identity,false,true)}>Retry refresh</button> <button disabled={!!busy} onClick={load}>Reload board</button></p>}
    {toast&&<div role="status" className="toast">{toast}<button aria-label="Dismiss notification" onClick={()=>setToast('')}>×</button></div>}
    {error&&!inlineImportError&&!taskDraft&&<p className="notice error" role="alert">{error} <button onClick={load}>Reload board</button></p>}
    {busy&&!empty&&activeTab!=='Files'&&<p role="status">{busy}</p>}

    {!data?<div className="board-skeleton" role="status" aria-label="Loading board"><span/><span/><span/></div>:!data.boards?<section className="empty-stage">{data.stale?<p className="notice error">Registered source files are unavailable. Restore the original attachment access or use a new Jira ticket.</p>:<ImportDrawer inline hideTitle data={{...data,files:live?.files||data.files}} call={(name,args)=>call(name,{...args,issueKey})} onApply={mutate} busy={busy} error={error}/>}</section>:
    <>
      {!identity&&semantic&&<p>Save these versions before adding comments or Jira tasks. <button onClick={async()=>{try{await call('register-revisions',{issueKey});await load()}catch(e){setError(e.message)}}}>Save versions</button></p>}
      <WorkspaceFrame collapsed={panelCollapsed}>
        <section className="viewer">
          {activeTab==='3D'&&semantic?<Suspense fallback={<p>Loading 3D viewer…</p>}><Board3D board={semantic} selected={selected} onSelect={ref=>pick(ref)}/></Suspense>:activeTab==='Documents'&&documents.length?<Suspense fallback={<p>Loading design document…</p>}><DocumentViewer documents={documents} selected={selected} onSelect={ref=>{if(semantic?.components.some(c=>c.ref===ref))pick(ref);}} Board={Board}/></Suspense>:<>
          <div className="section-head"><div className="view-strip" aria-label="Board views">{[['a',comparable?'Older':'Open PCB'],['b',comparable?'Newer':'Open PCB'],['overlay','Overlay'],['split','Side by side'],['xor','XOR']].filter(([m])=>activeTab==='Manufacturing'?false:['overlay','split','xor'].includes(m)?activeTab==='Changes'&&comparable:comparable&&boards[m]).map(([m,label])=><button key={m} aria-pressed={actualMode===m} onClick={()=>chooseMode(m)}>{label}</button>)}</div></div>
          {activeTab==='Manufacturing'&&fabricationLayers.length>=2&&<div className="view-strip">
            <button aria-pressed={compareGerber} onClick={()=>{setCompareGerber(v=>!v);setAlignment(identityAlignment);setXorResult(null);setGeometryLayer('');}}>Compare Gerber layers</button>
            {pairedGerber&&[['a','Older'],['b','Newer'],['overlay','Overlay'],['split','Side by side'],['xor','XOR']].map(([id,label])=><button key={id} aria-pressed={gerberMode===id} onClick={()=>setGerberMode(id)}>{label}</button>)}
          </div>}
          {activeTab==='Changes'&&comparable&&actualMode!=='art'&&<p className="comparison-sources"><strong>Older</strong> {boards.a.name} <span>→</span> <strong>Newer</strong> {boards.b.name}</p>}
          {board?<Suspense fallback={<div className="board-skeleton" role="status" aria-label="Loading board"><span/><span/><span/></div>}><Board key={JSON.stringify(data.ids)} revisionKey={JSON.stringify(data.ids)} board={displayBoard} cameraBounds={compareBounds} old={displayOld} sideBySide={displaySplit} alignment={alignment} sourceAlignment={displayMode==='a'?alignment:null} appearance={layerAppearance} xorActive={isXor} xorResult={isXor?xorResult:null} baselinePins={baselinePins} diff={changeSet} selected={selected} focus={locate} focusChanges={focusChanges} toggles={layerToggles} layerOverrides={layerOverrides} bottom={bottom} onBottom={setBottom} units={units} onUnits={setUnits} net={net} pins={actualMode==='art'||!annotations?emptyList:pins} layersOpen={layersOpen} onToggleLayers={()=>{setLayersOpen(v=>!v);setPanelCollapsed(false)}} onClearSelection={clearSelection} onSelect={(ref,baseline,pin)=>{pick(ref,'',baseline);setSelectedPin(pin||'');}}/></Suspense>:<p className="empty-stage">No fabrication files associated with this version.</p>}
          <div className="viewer-footer">{displayMode==='overlay'&&<span className="xor-older">Older artwork tint</span>}{net&&<span>Highlighted net: {net} <button onClick={()=>setNet('')}>Clear net</button></span>}{(actualMode==='overlay'||split)&&<><span className="legend"><i className="added"/>Added <i className="modified"/>Modified <i className="moved"/>Moved <i className="removed"/>Removed</span></>}

          </div></>}
        </section>
        <div className="inspection-column"><button className="panel-toggle" aria-expanded={!panelCollapsed} aria-controls="workspace-panel" onClick={()=>setPanelCollapsed(v=>!v)}>{panelCollapsed?'Show panel':'Hide panel'}</button><aside hidden={panelCollapsed} className="inspection-panel" id="workspace-panel" role="tabpanel" aria-labelledby={'workspace-tab-'+activeTab}>
          {rovoEnabled&&activeComparisonId&&<div className="actions">
            {comparable&&<button onClick={()=>askRovo('Explain changes using Diff board revisions and cite the exact changed fields. Do not infer design intent.')}>Explain changes</button>}
            {selected&&component&&<button onClick={()=>askRovo('Explain the selected component using Get board details and its recorded pins, footprint and values.')}>Explain component</button>}
            <button onClick={()=>askRovo('Summarize discussion using Get board activity, scoped to this exact comparison and explicit linked work.')}>Summarize discussion</button>
          </div>}
          {board?.format==='kicad'&&<label className="inspector-option"><input type="checkbox" checked={annotations} onChange={e=>setAnnotations(e.target.checked)}/>Comments on canvas</label>}
          {(actualMode==='overlay'||split)&&<label className="inspector-option"><input type="checkbox" checked={focusChanges} onChange={e=>setFocusChanges(e.target.checked)}/>Show changes only</label>}
          {layersOpen&&!['3D','Documents'].includes(activeTab)&&<section className="layer-inspector"><details open={layersOpen} onToggle={e=>setLayersOpen(e.currentTarget.open)}><summary>Layers and fabrication</summary>
              <Suspense fallback={<p>Loading layers…</p>}><LayerPanel layers={layerEntries} toggles={layerToggles} onToggle={updateLayerToggles} onCorrection={correctLayer} appearance={layerAppearance} onAppearance={updateAppearance}/></Suspense>
              {board?.warnings?.length>0&&<details><summary>Parser notes ({board.warnings.length})</summary>{board.warnings.map(w=><p key={w}>{w}</p>)}</details>}</details></section>}
          {activeTab==='Manufacturing'&&compareGerber&&<section className="geometry-tools">
            {pairedGerber&&compareOlder.layers[0].layer!==compareNewer.layers[0].layer&&<p className="muted">Selected files have different detected layer types.</p>}
            {gerberPair.map((value,index)=><label key={index}>{index===0?'Older layer':'Newer layer'}
              <select aria-label={index===0?'Older layer':'Newer layer'} value={value} onChange={event=>{setGerberPair(previous=>previous.map((id,i)=>i===index?event.target.value:id));setAlignment(identityAlignment);setXorResult(null);}}>
                <option value="">Select registered layer</option>{fabricationLayers.map((layer,i)=><option key={i} value={i}>{artworkName(layer)} · {layer.layer}</option>)}
              </select>
            </label>)}
          </section>}
          {((activeTab==='Changes'&&comparable)||pairedGerber)&&compareOlder&&compareNewer&&
            <Suspense fallback={<p>Loading geometry tools…</p>}><GeometryControls older={compareOlder} newer={compareNewer}
              layers={geometryLayers} layer={geometryLayer} onLayer={setGeometryLayer} alignment={alignment} onAlignment={setAlignment}
              enabled={isXor} onResult={setXorResult} onFocus={setLocate} drillChoices={pairedGerber?gerberSources:undefined}/></Suspense>}
          {(activeTab==='Viewer'||activeTab==='Manufacturing'||activeTab==='3D'||activeTab==='Documents')&&<ViewerInspector search={boardSearchBar} results={viewerSearchList} details={selectedDetails} query={boardQuery} manufacturing={activeTab==='Manufacturing'} artworkMatched={!!artworkAvailable}/>}
          {activeTab==='Changes'&&<ComparisonInspector search={boardSearchBar} details={selectedDetails}
            changes={changes} changeCount={changeSet.length} activeIndex={activeChangeIndex} selected={selected} selectedField={selectedField}
            onStep={stepChange} onSelect={pick} filter={filter} onFilter={setFilter} categories={categories} category={category} titleFor={titleFor}/>}
          {activeTab==='Components'&&<><Assembly showExport={false} key={data.ids?.b||data.ids?.a} keyId={data.ids?.b||data.ids?.a} board={inspectionBoard} selected={selected} query={boardQuery} onSelect={ref=>{pick(ref);setLocate({ref});}}/><BomInspector search={boardSearchBar} details={selectedDetails}
            board={inspectionBoard} components={filteredComponents} count={components.length} query={boardQuery}
            matches={componentMatchMap} selected={selected} onSelect={ref=>{pick(ref,'',split&&inspectBaseline);setLocate({ref});}}/></>}
          {activeTab==='Activity'&&<><div className="section-head"><h2>Activity</h2><div className="actions">{refreshButton}</div></div><small>{openCount} open / {comments.length} comments{refreshedAt?' · Updated '+refreshedAt.toLocaleTimeString():''}</small>{live?.parent&&<p className="parent-work">{live.parent.summary}{live.parent.status?' · '+live.parent.status:''}</p>}<h3>Comments</h3>{comments.length?comments.map(commentCard):<p className="muted">{refreshing&&!live?'Loading comments…':'No comments yet.'}</p>}<div className="comment-composer"><label>Comment location<select aria-label="Comment location" value={selected||'BOARD'} disabled={!!busy} onChange={e=>pick(e.target.value==='BOARD'?'':e.target.value)}><option value="BOARD">Board</option>{selected&&!components.some(c=>c.ref===selected)&&<option value={selected}>{selected}</option>}{components.map(c=><option key={c.ref}>{c.ref}</option>)}</select></label>{composer}</div><h3>Jira tasks</h3><LinkedWork items={work}/>{(general.length>0||legacyPins.length>0)&&<details><summary>General Jira tasks and earlier comments</summary><p className="muted">These items have no verified association with this comparison.</p><LinkedWork items={general}/>{legacyPins.map(p=><p key={p.number}>{p.componentRef} · {p.note}{p.task&&<Ticket id={p.task}/>}</p>)}</details>}</>}
          {activeTab==='3D'&&semantic&&<Stackup board={semantic}/>}
          {activeTab==='Files'&&<><div className="section-head"><h2>Sources</h2></div><label>Inspect local KiCad design documents<input type="file" aria-label="Local design documents" accept=".kicad_sch,.sch,.kicad_pro,.kicad_sym,.kicad_mod" multiple onChange={openDocuments}/></label><small>Local inspection only. Registered ticket sources stay locked.</small>{documentError&&<p role="alert">{documentError}</p>}<section className="opened-files" aria-label="Opened source files">{boards.a&&<div className="opened-file-row"><strong>Older</strong><span>{boards.a.name}</span></div>}{boards.b&&<div className="opened-file-row"><strong>Newer</strong><span>{boards.b.name}</span></div>}{!boards.a&&!boards.b&&boards.art&&<div className="opened-file-row"><strong>Fabrication</strong><span>{boards.art.layers?.length||0} layer(s)</span></div>}{boards.art&&(boards.a||boards.b)&&<div className="opened-file-row"><strong>Fabrication</strong><span>{boards.art.layers?.length||0} layer(s)</span></div>}{data.library?.length>0&&<div className="opened-file-links">{[...new Map(data.library.map(f=>[f.pageId,f])).values()].map(f=><button className="ticket" key={f.pageId} onClick={()=>openSource(f.pageId)}>{f.pageTitle} ↗</button>)}</div>}</section><p className="muted">Registered source files are locked to this Jira ticket.</p></>}
        </aside></div>
      </WorkspaceFrame>
      {taskDraft&&<SubtaskDialog draft={{...taskDraft,error:taskDraft.error?(error||'Could not create Jira task. Try again.'):''}} issueKey={issueKey} busy={busy} onChangeTitle={summary=>setTaskDraft(prev=>prev?{...prev,summary}:prev)} onSubmit={submitTask} onCancel={()=>{if(busy!=='Creating…'){setTaskDraft(null);if(taskDraft.error)setError('');}}}/>}
    </>}
  </main>
}
