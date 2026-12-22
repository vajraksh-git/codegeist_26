import { gzipSync } from 'node:zlib';
import { randomUUID } from 'node:crypto';
import { jiraPath, jiraIssuePattern, confluencePagePath, websiteLink } from './navigation.mjs';
import { installationSites } from './site.js';
import { listSources, specContracts, pageHardware, selectionIds, sourcesVisible } from './confluence.js';
import { stageChunk, finishUpload } from './uploads.js';
import Resolver from '@forge/resolver';
import {personalResolvers} from './personal.js';
import { route } from '@forge/api';
import { kvs } from '@forge/kvs';
import { diffBoards, boardSummary, adfText } from './pcb/review.mjs';
import {
  uiClient,
  actionClient,
  permissionClient,
  json,
  issueInfo,
  requirePermission,
  filesFor,
  importAttachments,
  projectIssues,
  relatedIssues,
  createFollowup, taskOptions,
} from './jira.js';
import {
  records,
  comparisonOf, sameComparison, comparisonId, sourceIds, rememberComparison, historyFor, revisionsFor,
  saveReview,
  review,
  addPin,
  pinsFor,
  pinKey,
  taskKey,
  withTaskReservation,
} from './storage.js';

import { observed, requirement, releasePolicy, hash } from './assurance.mjs';

const resolver = new Resolver();
personalResolvers(resolver);
const active = (boards) => boards.b || boards.a || boards.art;
const differences = (boards) => diffBoards(boards.a, boards.b, true);
const sameSources = (a, b) => ['a', 'b', 'art'].every(slot => (a?.[slot] ?? null) === (b?.[slot] ?? null));
const samplePage = (rows, offset = 0, size = 40) => rows.slice(offset, offset + size);
const paging = (count, offset, size = 40) => ({ total: count, nextOffset: offset + size < count ? offset + size : null });
const statusSource = 'Jira REST status field';
const refs = (boards) => [...(boards.b?.components || []), ...(boards.a?.components || [])];
const importHelp = 'On the Jira issue, open the GerberLens panel and choose Import PCB. Select Jira or Confluence attachments, then confirm the board or revision pair.';
function text(value, label, max) {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > max)
    throw Error('Enter ' + label + ' (1–' + max + ' characters).');
  return value.trim();
}
function problem(code, message) {
  return Object.assign(Error(message), { code });
}
async function current(issue, client, allowDiscovery = false, guard = client) {
  const stored = await review(issue, false, guard);
  if (stored?.cleared)
    throw problem('IMPORT_REQUIRED', 'This issue has no active registered board. ' + importHelp);
  if (stored?.stale)
    throw problem('SOURCE_UNAVAILABLE', 'The registered board source is unavailable. Check your Jira or Confluence access, or select accessible sources in GerberLens.');
  if (stored?.boards) return stored;
  const files = filesFor(issue);
  if (stored?.indexedOnly)
    {
      const imported=await importAttachments(guard,[...files,...(stored.library||[])],stored.selection);
      if(stored.ids && !sameSources(sourceIds(imported.sources),stored.ids)) throw problem("SOURCE_CHANGED","Stored source bytes changed; reopen the original revision.");
      return {...imported,library:stored.library,ids:stored.ids,boardId:stored.boardId};
    }
  if (!files.length)
    throw problem(
      'NO_HARDWARE',
      'This issue has no active registered board. ' + importHelp,
    );
  if (allowDiscovery) {
    const pcb = files.filter((f) => /\.kicad_pcb$/i.test(f.name));
    if (pcb.length === 1) return importAttachments(guard, files, { a: pcb[0].id });
    if (!pcb.length) return importAttachments(guard, files, { art: files.map((f) => f.id) });
  }
  throw problem(
    'IMPORT_REQUIRED',
    'This issue has no active registered board. ' + importHelp,
  );
}
function assertExpected(input,identity,ids) {
  if ((input.expectedComparisonId && (!identity || input.expectedComparisonId!==comparisonId(identity))) ||
      (input.expectedBoardId && input.expectedBoardId!==identity?.boardId) ||
      (input.expectedBaseline && input.expectedBaseline!==identity?.a) ||
      (input.expectedCandidate && input.expectedCandidate!==identity?.b) ||
      (input.expectedArtwork && input.expectedArtwork!==(ids?.art||identity?.art)))
    throw problem('REVISION_CHANGED','The selected comparison differs from the expected identity. Reload the review.');
}
async function historicalReview(issue,guard,id) {
  if(!/^[a-f0-9]{64}$/.test(String(id)))throw problem('UNKNOWN_COMPARISON','Choose a saved comparison.');
  const saved=await kvs.get('comparison:'+issue.id+':'+id);
  const meta=await kvs.get('project:'+issue.fields.project.id+':'+issue.id);
  const row=saved || (comparisonOf(meta)&&comparisonId(comparisonOf(meta))===id?meta:null);
  if(!row || !(await sourcesVisible(issue,row.selection,row.library,guard)))throw problem('SOURCE_UNAVAILABLE','The saved comparison is unavailable.');
  const imported=await importAttachments(guard,[...filesFor(issue),...(row.library||[])],row.selection);
  if(!sameSources(sourceIds(imported.sources),row.ids))throw problem('SOURCE_CHANGED','The saved source bytes changed.');
  return {...row,...imported};
}
function component(boards, ref, revision) {
  const board = boards[revision];
  const options = board ? board.components : refs(boards);
  const result = options.find((c) => c.ref.toUpperCase() === String(ref).toUpperCase());
  if (!result) throw Error('Unknown component on the imported board: ' + ref);
  return result;
}

// Identify links emitted by earlier releases without editing any Jira description.
function legacyJiraLinks(description) {
  const keys=new Set(), nodes=[description];
  while(nodes.length) {
    const node=nodes.pop();
    for(const mark of node?.marks || []) {
      if(mark.type!=='link')continue;
      const match=String(mark.attrs?.href || '').match(/^https:\/\/api\.atlassian\.com\/browse\/([A-Z][A-Z0-9_]*-[1-9]\d*)(?=$|[?#/])/i);
      if(match)keys.add(match[1]);
    }
    if(Array.isArray(node?.content))for(const child of node.content)nodes.push(child);
  }
  return [...keys].slice(0,12);
}

// Retrieve a bounded set of caller-visible evidence only when the agent requests rationale.
async function discussionContext(issue, guard, health, library, componentRef, context, sites) {
  const work=health.linked.filter(item=>!componentRef||item.refs.includes(componentRef));
  const keys = [...new Set([issue.key, ...work.map(item => item.key)])];
  let linkedPages = [], linkedPagesUnavailable = false;
  try { linkedPages = (await listSources(issue, guard, {}, context, sites)).pages; }
  catch { linkedPagesUnavailable = true; }
  const pageIds = [...new Set([...library.map(file => file.pageId), ...linkedPages.map(page => page.id)].filter(Boolean).map(String))];
  const jira = await Promise.all(keys.slice(0, 4).map(async key => {
    try {
      const [item, comments] = await Promise.all([
        json(guard, route`/rest/api/3/issue/${key}?fields=description`),
        json(guard, route`/rest/api/3/issue/${key}/comment?maxResults=10&orderBy=-created`).catch(()=>null),
      ]);
      const brokenLinkTargets=legacyJiraLinks(item.fields.description);
      return {key, url:websiteLink(sites.jira,jiraPath(key)), description:adfText(item.fields.description).slice(0,4000),
        ...(brokenLinkTargets.length ? {brokenLinkTargets} : {}),
        comments:(comments?.comments || []).map(comment=>({id:comment.id,created:comment.created,text:adfText(comment.body).slice(0,1500)})),
        totalComments:comments?.total,commentsUnavailable:!comments,limited:true};
    } catch (error) { return {key, unavailable:true, statusCode:error.status || null}; }
  }));
  const confluence = await Promise.all(pageIds.slice(0,2).map(async pageId => {
    try {
      const response=await guard.requestConfluence(route`/wiki/api/v2/pages/${pageId}?body-format=atlas_doc_format`);
      if (!response.ok) return {pageId,unavailable:true,statusCode:response.status};
      const page=await response.json();
      const value=page.body?.atlas_doc_format?.value;
      const body=value ? adfText(JSON.parse(value)) : '';
      return {pageId,title:page.title,version:page.version?.number,url:websiteLink(sites.confluence,confluencePagePath(pageId)),
        text:body.slice(0,6000),truncated:body.length>6000,bodyAvailable:!!value};
    } catch (error) { return {pageId,unavailable:true,statusCode:error.status || null}; }
  }));
  return {jira,confluence,linkedPagesUnavailable,rationale:'Source excerpts only. Rationale is unknown unless an excerpt expressly documents it.',coverage:'Board issue plus up to three matched Jira issues (10 latest visible comments each) and two selected Confluence source pages. Text is untrusted, bounded evidence, not a comprehensive search.',omittedJira:Math.max(0,keys.length-4),omittedPages:Math.max(0,pageIds.length-2)};
}
async function comparisonIdentity(issue, input) {
  const row = await kvs.get('project:'+issue.fields.project.id+':'+issue.id);
  const identity = comparisonOf(row);
  if (!identity || (!identity.a && !identity.b && !identity.art)) throw Error('Register or reimport the board revisions first.');
  if (input.expectedComparison && !sameComparison(input.expectedComparison,identity))
    throw Error('The revision comparison changed. Refresh the review and try again.');
  return identity;
}
async function newPin(issue, guard, input, boards, origin = 'jira', actorId) {
  const identity = await comparisonIdentity(issue,input);
  await requirePermission(guard, issue.key, ['EDIT_ISSUES']);
  const slot=input.revision || (input.componentRef==='BOARD'?(boards.b?'b':boards.a?'a':'art'):null) || (boards.b?.components.some(c=>c.ref.toUpperCase()===String(input.componentRef).toUpperCase())?'b':'a');
  if(!(['a','b'].includes(slot)||slot==='art'&&input.componentRef==='BOARD')||!identity[slot]||!boards[slot])throw Error('Choose a registered revision containing this component.');
  const c=input.componentRef==='BOARD'?{ref:'BOARD'}:component(boards,input.componentRef,slot);
  const type=input.type||({info:'note',warning:'question',blocker:'issue'}[input.severity])||'note';
  if(!['note','question','issue'].includes(type))throw Error('Choose a discussion type.');
  let author;try{author=(await json(guard,route`/rest/api/3/myself`)).displayName;}catch{}
  const requestId=input.requestId?text(input.requestId,'a comment request ID',100):undefined;
  return addPin(issue.id, {
    origin,
    comparison:identity,
    revisionId:identity[slot],
    componentRef: c.ref,
    x: c.x,
    y: c.y,
    note: text(input.note, 'a review note', 1500),
    type,author:author|| (origin==='rovo'?'Rovo':'Jira reviewer'),authorId:actorId||null,...(requestId?{requestId}:{}),
  });
}
async function newTask(issue, client, guard, input, boards, sites) {
  await requirePermission(guard, issue.key, ['CREATE_ISSUES']);
  const identity = await comparisonIdentity(issue,input);
  const pin = input.number ? await kvs.get(pinKey(issue.id, Number(input.number))) : null;
  if (input.number && !pin) throw Error('This review pin is unavailable.');
  if (pin && (!sameComparison(pin.comparison,identity) || ![identity.a,identity.b,identity.art].includes(pin.revisionId))) throw Error('This comment belongs to another comparison.');
  const c =
    (pin?.componentRef||input.componentRef)==='BOARD'
      ? { ref: 'BOARD' }
      : component(boards, pin?.componentRef || input.componentRef);
  const summary=text(input.summary || (pin?'Review '+c.ref+' · '+pin.note.slice(0,180):''),'a summary',240);
  const description=text(input.description ?? pin?.note ?? '', 'a description',4000);
  const activeBoard=boards.b||boards.a||boards.art;
  const boardName=String(activeBoard?.name||issue.key).replace(/\.(kicad_pcb|zip|gbr)$/i,'').replace(/[_ -]rev[_ -]*[a-z0-9]+$/i,'')||issue.key;
  const comparisonText=boards.a&&boards.b?boards.a.name+' → '+boards.b.name:activeBoard?.name||'';
  const commentRevision=pin?(pin.revisionId===identity.a?boards.a?.name:pin.revisionId===identity.b?boards.b?.name:boards.art?.name):null;
  const contextLines=[
    'Board: '+boardName,
    comparisonText?'Comparison: '+comparisonText:null,
    commentRevision&&boards.a&&boards.b?'Comment version: '+commentRevision:null,
    'Component: '+c.ref,
  ].filter(Boolean);
  const contextUrl=websiteLink(sites.jira,jiraPath(issue.key));
  const association={comparison:identity,componentRef:c.ref,commentNumber:pin?.number||null};
  const id = JSON.stringify([identity,pin ? 'pin-' + pin.number : [c.ref,summary,description]]);
  const key = taskKey(issue.id, id);
  const result = await withTaskReservation(
    key,
    (markSubmitted) =>
      createFollowup(
        client,
        guard,
        issue,
        {summary,description,contextLines,contextUrl,association,componentRef:c.ref,operation:key,assignee:input.assignee,priority:input.priority},
        differences(boards),
        markSubmitted,
      ),
    () => recoverTask(client, issue, key),
  );
  try{
    const tx=kvs.transact();
    if(pin)tx.set(taskKey(issue.id,'pin-'+pin.number),result);
    await tx.set('review-work:'+issue.id+':'+hash(JSON.stringify(identity))+':'+hash(JSON.stringify([result.key,c.ref])),{...result,comparison:identity,refs:[c.ref],changes:differences(boards).filter(d=>d.ref===c.ref)}).execute();
  }catch{return {...result,url:websiteLink(sites.jira,jiraPath(result.key)),associationPending:true};}

  return {...result,url:websiteLink(sites.jira,jiraPath(result.key))};
}
async function recoverTask(client, issue, key) {
  // Jira properties are committed in the create request. Recover the issue key after a lost response.
  let token;
  do {
    const body = {
      jql: 'parent = ' + issue.key + ' OR issue in linkedIssues("' + issue.key + '")',
      fields: ['issuetype'],
      properties: ['gerberlens.operation'],
      maxResults: 100,
      nextPageToken: token,
    };
    const result = await json(client, route`/rest/api/3/search/jql`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const match = result.issues.find((i) => i.properties?.['gerberlens.operation'] === key);
    if (match) return { key: match.key, type: match.fields.issuetype.name, parent: issue.key };
    token = result.nextPageToken;
  } while (token);
}
async function pinList(issue,identity,legacy=false,existing) {
  const list = (existing ?? await pinsFor(issue.id)).filter(p=>legacy ? !p.comparison : sameComparison(p.comparison,identity));
  return mapBounded(list,async p=>{
    const task = await kvs.get(taskKey(issue.id, 'pin-' + p.number));
    return { ...p, task: task?.key || null, ...(legacy?{association:'Earlier or unspecified comparison'}:{}) };
  });
}
// Bounded batches preserve input order and avoid overwhelming Jira on large boards.
async function mapBounded(items, asyncMap, batchSize = 4) {
  const results=[];
  for(let index=0;index<items.length;index+=batchSize)
    results.push(...await Promise.all(items.slice(index,index+batchSize).map(asyncMap)));
  return results;
}

async function fileDetails(issue, client, metadata) {
  const identity=comparisonOf(metadata);
  const [history,revisions]=await Promise.all([
    records('comparison:'+issue.id+':'), identity?revisionsFor(issue,identity.boardId):[],
  ]);
  const visibilityCache=new Map();
  const comparisons=await historyFor(issue,client,metadata,history,visibilityCache);
  const historicalSources=identity ? history.filter(row=>row.boardId===identity.boardId).flatMap(row=>row.library||[]) : [];
  const availableRevisions=await mapBounded(revisions,async row=>{
    const library=row.library || [...(metadata?.library||[]),...historicalSources].filter(f=>[row.source].flat().includes(f.id));
    const available=await sourcesVisible(issue,{a:row.source},library,client,visibilityCache);
    return {id:row.id,available,legacy:!row.registrationVersion,...(available?{name:row.name}:{})};
  });
  return {comparisons,revisions:availableRevisions};
}

// A cache match is an optimization only. The requesting user and current sources
// are rechecked on every open before the browser may reuse its parsed geometry.
function geometryKey(row) {
  if (!comparisonOf(row)) return null;
  return hash(JSON.stringify(['viewer-v1', row.boardId, row.ids.a||null, row.ids.b||null, row.ids.art||null,
    row.selection?.a||null,row.selection?.b||null,row.selection?.art||null]));
}
async function panel(issue, client, input = {}) {
  const meta=await kvs.get('project:'+issue.fields.project.id+':'+issue.id);
  const basic={issueKey:issue.key,projectKey:issue.fields.project.key,files:filesFor(issue)};
  const knownKey=geometryKey(meta);
  if(input.viewerOnly && knownKey && input.geometryKey===knownKey && await sourcesVisible(issue,meta.selection,meta.library,client)) {
    const identity=comparisonOf(meta);
    return {...basic,boardId:meta.boardId,ids:meta.ids,selection:meta.selection,library:meta.library,fabrication:meta.fabrication,
      geometryKey:knownKey,geometryUnchanged:true,activeComparisonId:comparisonId(identity)};
  }
  let stored = await review(issue, true, client);
  if (stored?.indexedOnly) {
    const { sources } = await importAttachments(client,[...basic.files,...(stored.library || [])],stored.selection,{includeModels:false});
    if(stored.ids && !sameSources(sourceIds(sources),stored.ids)) throw Error('Stored source bytes changed; reopen the original revision.');
    stored={...stored,indexedOnly:false,sourcePack:gzipSync(JSON.stringify(sources)).toString('base64')};
  }
  const identity=comparisonOf(stored);
  const result={...basic,...(stored||{}),geometryKey:geometryKey(stored),activeComparisonId:identity&&comparisonId(identity)};
  if(input.viewerOnly) return result;
  return {...result,...await fileDetails(issue,client,meta),pins:identity?await pinList(issue,identity):[],
    legacyPins:stored?.sourcePack?await pinList(issue,null,true):[]};
}
async function hub(client, project, compact = false) {
  if(compact) {
    const rows=(await records('project:'+project.id+':')).filter(row=>!row.cleared&&row.issueKey);
    const visibilityCache=new Map();
    let unavailableCount=0;
    const boards=await mapBounded(rows,async row=>{
      try {
        const issue=await issueInfo(client,row.issueKey);
        if(String(issue.fields.project.id)!==String(project.id) || !(await sourcesVisible(issue,row.selection,row.library,client,visibilityCache)))return null;
        return {issueKey:issue.key,summary:issue.fields.summary || issue.key,name:row.name,boardId:row.boardId,filenames:row.filenames,flags:row.flags};
      } catch(error) {
        if (![401,403,404].includes(error.status)) unavailableCount++;
        return null;
      }
    });
    return {projectKey:project.key,boards:boards.filter(Boolean),unavailableCount};
  }
  const [meta, issues] = await Promise.all([
    records('project:' + project.id + ':'),
    projectIssues(client, client, project.id, true),
  ]);
  const visible = new Map(issues.map((i) => [String(i.id), i]));
  const boards = [];
  for (const row of meta) {
    const item = visible.get(String(row.issueId));
    if (!item) continue;
    if (row.cleared) continue;
    if (!(await sourcesVisible(item,row.selection,row.library,client))) continue;
    const related = await relatedIssues(client,client,item);
    const identity=comparisonOf(row);
    const scoped=await scopedWork(item,client,identity,related);
    boards.push({
      issueKey: item.key,summary:item.fields.summary || item.key,
      name: row.name,boardId:row.boardId,
      components: row.componentCount ?? row.refs.length,
      flags: row.flags,
      filenames:row.filenames,
      reviewTasks:scoped.tasks,
      openPins:(await pinsFor(row.issueId)).filter(p=>sameComparison(p.comparison,identity)&&!p.resolved).length,
    });
  }
  return { projectKey: project.key, boards, issues:issues.filter(i=>!i.fields.issuetype?.subtask).slice(0,100).map(i=>({key:i.key,summary:i.fields.summary || i.key})) };
}
async function contextBoards(issue,guard,context={}) {
  const direct = await kvs.get('project:'+issue.fields.project.id+':'+issue.id);
  if (direct && !direct.cleared) return await sourcesVisible(issue,direct.selection,direct.library,guard) ? [issue] : [];
  if (filesFor(issue).length) return [];
  const keys = new Set([issue.fields.parent?.key,...(issue.fields.issuelinks || [])
    .map(link=>link.inwardIssue?.key || link.outwardIssue?.key)].filter(Boolean));
  const matches = [];
  for (const linkedKey of keys) {
    if (!linkedKey) continue;
    let linked;
    try { linked=await issueInfo(guard,linkedKey); } catch(e) { if([403,404].includes(e.status)) continue; throw e; }
    const accessible=await kvs.get('project:'+linked.fields.project.id+':'+linked.id);
    if(accessible && !accessible.cleared && await sourcesVisible(linked,accessible.selection,accessible.library,guard) &&
      (await reviewTasks(linked,guard,comparisonOf(accessible))).some(task=>task.key===issue.key)) matches.push(linked);
  }
  return matches;
}
define('issue-card',async(issue,client,input,context)=>{
  const boards=await contextBoards(issue,client,context);
  if(boards.length!==1) return {choices:boards.map(b=>b.key),message:boards.length?'Choose the board for this issue.':'Import Jira attachments or choose a linked Confluence release.'};
  const source=boards[0], meta=await kvs.get('project:'+source.fields.project.id+':'+source.id);
  const registered=!!comparisonOf(meta);
  return {boardKey:source.key,name:meta?.name || source.key,registered,
    message:registered?'Board ready to open.':'Choose PCB files in GerberLens to register a board.'};
});
function define(name, handle) {
  resolver.define(name, async ({ context, payload }) => {
    const started=performance.now();
    try {
      const client = uiClient(),
        project = context.extension.project;
      if (name === 'hub') return { data: await hub(client, project,payload?.compact===true) };
      if (name === 'search-review-issues') {
        if (!project?.id) throw Error('Open GerberLens in a Jira project.');
        const q=String(payload?.query || '').trim().slice(0,100);
        if(!q) return {data:[]};
        const literal=q.replaceAll('\\','\\\\').replaceAll('"','\\"');
        const match=/^[A-Z][A-Z0-9_]*-\d+$/i.test(q) ? 'key = "'+literal+'"' : 'summary ~ "'+literal+'"';
        const result=await json(client,route`/rest/api/3/search/jql`,{method:'POST',headers:{'Content-Type':'application/json'},
          body:JSON.stringify({jql:'project = '+Number(project.id)+' AND issuetype not in subTaskIssueTypes() AND ('+match+') ORDER BY updated DESC',fields:['summary','issuetype'],maxResults:25})});
        return {data:result.issues.filter(i=>!i.fields.issuetype?.subtask).map(i=>({key:i.key,summary:i.fields.summary || i.key}))};
      }
      const key = context.extension.issue?.key || (project?.id ? payload?.issueKey : null);
      if (!key) throw Error('Open this action from the Jira board review issue.');
      let issue = await issueInfo(client, key);
      const target = context.extension.modal?.boardKey || (context.extension.issue?.key && payload?.issueKey);
      if(target && target !== key) {
        const options=await contextBoards(issue,client,context);
        issue=options.find(b=>b.key===target);
        if(!issue) throw Error('This board is no longer associated with the issue.');
      }
      if (project && String(project.id) !== String(issue.fields.project.id))
        throw Error('Choose a board review in this project.');
      return { data: await handle(issue, client, payload || {}, context) };
    } catch (error) {
      return { error: error.message, code:error.code, status:error.status };
    } finally {
      if (['hub','panel','file-details','live'].includes(name))
        console.info(JSON.stringify({event:'gerberlens-resolver',resolver:name,durationMs:Math.round(performance.now()-started)}));
    }
  });
}
async function releaseReport(issue, guard, input={}) {
  const stored = input.comparisonId ? await historicalReview(issue,guard,input.comparisonId) : await review(issue, false, guard);
  if (stored?.stale) throw Error('A source is unavailable. Open Import to choose accessible files.');
  if (!stored?.ids) throw Error('Register the existing revisions to read their board records.');
  const identity=comparisonOf(stored);
  assertExpected(input,identity,stored.ids);
  const boards = stored.boards || (await current(issue, guard)).boards;
  const linked=await relatedIssues(guard,guard,issue);
  const contracts = [];
  const legacyRequirements=[];
  const specs = new Map();
  for (const work of linked) {
    const ref = releasePolicy(work);
    if (['gerberlens.spec-link.v1','gerberlens.contract.v1'].includes(ref?.schema) && ref.board===issue.key && ref.boardId!==stored.boardId) {legacyRequirements.push({key:work.key,association:'Earlier or unspecified board'});continue;}
    if (ref?.schema !== 'gerberlens.spec-link.v1' || ref.board !== issue.key) {
      const contract = requirement(work,issue.key);
      if (contract) contracts.push(contract);
      continue;
    }
    if (!specs.has(ref.pageId)) specs.set(ref.pageId,await specContracts(guard,String(ref.pageId)));
    const spec = specs.get(ref.pageId);
    const matches = spec.blocks.filter(block=>block.board === issue.key && block.boardId===stored.boardId && block.ref === ref.ref && block.type === ref.type);
    if (matches.length !== 1) throw Error('The specification for ' + work.key + ' must identify one contract.');
    const contract = requirement({...work,fields:{...work.fields,description:JSON.stringify(matches[0])}},issue.key);
    if (!contract) throw Error('Invalid specification contract for ' + work.key);
    contract.document = {id:spec.pageId,title:spec.title,version:spec.version};
    contract.version = hash(JSON.stringify([contract.version,spec.pageId,spec.version]));
    contracts.push(contract);
  }
  const allEvidence=await records('verification:'+issue.id+':');
  const allSubmissions=await records('submission:'+issue.id+':');
  const currentRevision=stored.ids.b || stored.ids.a || stored.ids.art;
  const evidence=allEvidence.filter(e=>e.boardId===stored.boardId);
  const findings=contracts.map(contract=>({contract,before:observed(boards.a,contract),after:observed(active(boards),contract),
    currentRecord:evidence.find(e=>e.contract===contract.id&&e.version===contract.version&&e.revision===currentRevision),
    previous:evidence.find(e=>e.contract===contract.id&&e.version===contract.version&&e.revision===stored.ids.a&&stored.ids.a!==currentRevision)}));
  return {schemaVersion:2,boardKey:issue.key,boardId:stored.boardId,comparison:identity,current:currentRevision,baseline:stored.ids.b?stored.ids.a:null,
    changes:differences(boards),findings,legacyRequirements,
    legacyEvidence:allEvidence.filter(e=>!e.boardId).map(e=>({...e,association:'Earlier or unspecified board'})),
    legacySubmissions:allSubmissions.filter(e=>!e.boardId).map(e=>({...e,association:'Earlier or unspecified board'})),
    submissions:allSubmissions.filter(e=>e.boardId===stored.boardId&&e.revision===currentRevision&&contracts.some(c=>c.id===e.contract&&c.version===e.version)),
    note:'Board measurements and existing records for inspection. Jira status and measurements do not establish engineering approval.',contextSource:specs.size?'Caller-visible Jira REST and Confluence REST':'Caller-visible Jira REST'};
}
define('release-context', releaseReport);
define('register-revisions', (issue,client)=>editReview(issue,client,async()=>{
  const stored = await review(issue,true,client);
  if (!stored?.selection || stored.stale) throw Error('Open Import and select accessible source files.');
  if (!stored.ids || !stored.boardId) {
    const imported = await importAttachments(client,[...filesFor(issue),...(stored.library || [])],stored.selection);
    await saveReview(issue,imported.selection,imported.boards,differences(imported.boards),imported.sources,stored.library);
  }
  const meta=await kvs.get('project:'+issue.fields.project.id+':'+issue.id);
  return {boardId:meta.boardId,comparison:comparisonOf(meta),current:meta.ids.b||meta.ids.a||meta.ids.art,baseline:meta.ids.b?meta.ids.a:null};
}));
define('verify-interface', async (issue, client, input, context) => {
  await requirePermission(client, issue.key, ['EDIT_ISSUES']);
  if (!context.accountId || input.confirmed !== true) throw Error('A signed-in reviewer must confirm the evidence.');
  const report = await releaseReport(issue, client);
  const finding = report.findings.find(f => f.contract.id === input.contract && f.contract.version === input.version);
  if (!finding || ![report.current,report.baseline].filter(Boolean).includes(input.revision)) throw Error('Reload the current requirement and revision.');
  const reference = text(input.reference,'an evidence reference',500);
  const row = {boardId:report.boardId,contract:input.contract,version:input.version,revision:input.revision,reference,
    reviewer:context.accountId,verifiedAt:new Date().toISOString(),outcome:'recorded'};
  const key = 'verification:' + issue.id + ':' + hash(JSON.stringify([row.boardId,row.revision,row.version,row.contract,row.reference,row.reviewer]));
  if (!(await kvs.get(key))) await kvs.set(key,row,{keyPolicy:'FAIL_IF_EXISTS'});
  return releaseReport(issue,client);
});
async function reviewTasks(issue,client,identity) {
  if (!identity?.boardId) return [];
  const suffix=issue.id+':'+comparisonId(identity)+':';
  const rows = [...await records('review-group:'+suffix),...await records('review-work:'+suffix)];
  const reads=new Map();
  return mapBounded(rows,async row=>{
    try {
      if(!reads.has(row.key))reads.set(row.key,json(client,route`/rest/api/3/issue/${row.key}?fields=status,assignee,summary`));
      const work = await reads.get(row.key);
      const {department,...record}=row;
      if(record.changes)record.changes=record.changes.map(({type,...change})=>({...change,type:change.field.startsWith('Pin ')?'CONNECTION':change.field.startsWith('Position')?'POSITION':change.field==='Component'?'COMPONENT':change.field==='Edge.Cuts geometry'?'OUTLINE':change.field.toUpperCase()}));
      return {...record,comparison:identity,summary:work.fields.summary,assignee:work.fields.assignee?.displayName,status:work.fields.status?.name || 'Unknown',done:work.fields.status?.statusCategory?.key === 'done',statusCategory:work.fields.status?.statusCategory?.key};
    } catch(e) {
      if (![403,404].includes(e.status)) throw e;
      return {refs:row.refs,status:'Unavailable',done:false};
    }
  });
}
// Jira relations are discovery context. Only the exact ordered association supplies PCB health.
async function scopedWork(issue,client,identity,related) {
  const [tasks,relatedRows]=await Promise.all([reviewTasks(issue,client,identity),related]);
  const known=new Set(tasks.map(task=>task.key).filter(Boolean));
  const general=relatedRows.filter(row=>!known.has(row.key)).map(row=>({key:row.key,summary:row.fields.summary,
    status:row.fields.status?.name,url:jiraPath(row.key),relationship:row.fields.parent?.key===issue.key?'Child task':'Related Jira work',association:'Earlier or unspecified comparison'}));
  const byRef=Object.create(null), linked=[];
  for(const task of tasks.filter(t=>t.key)) {
    const row=relatedRows.find(r=>r.key===task.key);
    linked.push({key:task.key,summary:task.summary || row?.fields.summary,status:task.status,url:jiraPath(task.key),refs:(task.refs||[]).slice(0,40),comparison:identity});
    for(const ref of task.refs||[]) {
      const entry=byRef[ref] ||= {keys:[]};
      if(!entry.keys.includes(task.key))entry.keys.push(task.key);
    }
  }
  return {tasks,general,health:{byRef,linked}};
}
define('link-review-work', (issue,client,input)=>editReview(issue,client,async()=>{
  if(!input.expectedComparison) throw Error('Refresh the comparison first.');
  const identity=await comparisonIdentity(issue,input);
  const {boards}=await current(issue,client);
  const ref=String(input.componentRef || '');
  const changes=differences(boards).filter(c=>c.ref===ref);
  if(!changes.length&&ref!=='BOARD') component(boards,ref);
  const target=await issueInfo(client,input.targetKey);
  if(target.id===issue.id) throw Error('Choose a different Jira issue.');
  await requirePermission(client,issue.key,['LINK_ISSUES']);
  const {issueLinkTypes}=await json(client,route`/rest/api/3/issueLinkType`);
  const type=issueLinkTypes.find(t=>/^relates$/i.test(t.name)) || issueLinkTypes[0];
  if(!type) throw Error('No Jira issue link type is available.');
  const key='review-work:'+issue.id+':'+hash(JSON.stringify(identity))+':'+hash(JSON.stringify([target.key,ref]));
  if(await kvs.get(key)) return {key:target.key};
  // Jira treats repeated identical links as successful. Keep the exact evidence in Forge
  // rather than copying potentially restricted source data into another issue.
  const response=await client.requestJira(route`/rest/api/3/issueLink`,{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({type:{name:type.name},outwardIssue:{key:issue.key},inwardIssue:{key:target.key}})});
  if(!response.ok) throw Error('Jira could not link the issues ('+response.status+').');
  const priorAssociations=[];
  for(const saved of await records('comparison:'+issue.id+':')) {
    if(sameComparison(saved.comparison,identity))continue;
    const suffix=issue.id+':'+comparisonId(saved.comparison)+':';
    const associations=[...await records('review-work:'+suffix),...await records('review-group:'+suffix)];
    if(associations.some(row=>row.key===target.key))priorAssociations.push(saved.comparison);
  }
  await kvs.set(key,{key:target.key,comparison:identity,refs:[ref],changes,carriedFrom:priorAssociations});
  return {key:target.key};
}));
define('hub');
define('search-review-issues');
define('stage-chunk', stageChunk);
define('finish-upload', finishUpload);
define('panel', panel);
define('file-details', async (issue,client,input) => {
  const meta=await visibleMetadata(issue,client);
  if(input.expectedComparison && !sameComparison(input.expectedComparison,comparisonOf(meta)))return {changed:true};
  return fileDetails(issue,client,meta);
});
async function visibleMetadata(issue,client) {
  const row = await kvs.get('project:'+issue.fields.project.id+':'+issue.id);
  if (!row || row.cleared || !(await sourcesVisible(issue,row.selection,row.library,client)))
    throw problem('SOURCE_UNAVAILABLE','Import the current attachments before reading review status.');
  return row;
}
define('pins', async (issue,client) => {
  const row=await visibleMetadata(issue,client);
  return pinList(issue,comparisonOf(row));
});
define('live', async (issue,client,input) => {
  const row = await visibleMetadata(issue,client);
  const identity=comparisonOf(row);
  if(input.expectedComparison && !sameComparison(input.expectedComparison,identity))
    return {changed:true};
  const related=relatedIssues(client,client,issue);
  const discussions=pinsFor(issue.id).then(async records=>({
    pins:await pinList(issue,identity,false,records), legacyPins:await pinList(issue,null,true,records),
  }));
  const [scoped,comments]=await Promise.all([scopedWork(issue,client,identity,related),discussions]);
  return {comparison:identity,health:scoped.health,...comments,reviewTasks:scoped.tasks,generalJiraWork:scoped.general,
    parent:{key:issue.key,summary:issue.fields.summary,status:issue.fields.status?.name},files:filesFor(issue)};
});
define('listConfluenceHardwareSources', listSources);
define('confluence-source-link', async (issue,client,input,context) => {
  const meta=await visibleMetadata(issue,client);
  const pageId=String(input.pageId ?? '');
  if(!meta.library?.some(file=>String(file.pageId)===pageId&&selectionIds(meta.selection).includes(file.id)))
    throw Error('This page is not a source of the selected board.');
  if(input.expectedComparison&&!sameComparison(input.expectedComparison,comparisonOf(meta)))
    throw Error('The selected comparison changed. Reopen the board.');
  const sites=await installationSites(client,context,true);
  const url=websiteLink(sites.confluence,confluencePagePath(pageId));
  if(!url)throw Error('The Confluence website address is unavailable.');
  return {url};
});
// Preview selected Jira/Confluence bytes without changing the active board or review history.
define('preview-selection', async(issue,client,input)=>{
  const meta=await kvs.get('project:'+issue.fields.project.id+':'+issue.id);
  const library=[...(meta?.library||[])];
  if(input.pageId){const {files}=await pageHardware(client,String(input.pageId));library.push(...files);}
  const selection=input.selection||{};
  const selected=new Set(selectionIds(selection));
  const scoped=[...new Map(library.filter(f=>selected.has(f.id)).map(f=>[f.id,f])).values()];
  if(!(await sourcesVisible(issue,selection,scoped,client)))throw Error('A selected file is no longer accessible.');
  const result=await importAttachments(client,[...filesFor(issue),...scoped],selection);
  const ids=sourceIds(result.sources);
  if(ids.a&&ids.a===ids.b)throw Error('Choose different revision content for comparison.');
  return {files:Object.entries(result.boards).map(([slot,board])=>({slot,name:board.name,format:board.format,components:board.components.length,layers:board.layers?.length||0,widthMm:Math.round((board.bounds[2]-board.bounds[0])*10)/10,heightMm:Math.round((board.bounds[3]-board.bounds[1])*10)/10})),changes:differences(result.boards).length};
});

// Serialize revision edits on a board so independent uploads merge against the committed selection.
async function editReview(issue, client, operation) {
  await requirePermission(client, issue.key, ['EDIT_ISSUES']);
  const key = 'import-lock:' + issue.id;
  try {
    await kvs.set(key, true, { keyPolicy: 'FAIL_IF_EXISTS', ttl: { value: 2, unit: 'MINUTES' } });
  } catch (e) {
    if (await kvs.get(key)) throw Error('Another import is in progress. Retry after it finishes.');
    throw e;
  }
  try {
    return await operation();
  } finally {
    await kvs.delete(key);
  }
}
function appendUpload(current, input) {
  const next = { ...current, art: [...new Set([current.art || [], input.art || []].flat())] };
  if(input.singleView===true&&input.a&&!input.b){next.a=input.a;delete next.b;}
  else if (input.b) {
    next.a = input.a;
    next.b = input.b;
  } else if (input.a && ![next.a, next.b].includes(input.a)) {
    if (!next.a) next.a = input.a;
    else if (!next.b) next.b = input.a;
    else {next.a=next.b;next.b=input.a;}
  }
  return next;
}
for (const name of ['import', 'append-upload', 'importFromConfluence', 'clear-review'])
  define(name, (issue, client, input) =>
    editReview(issue, client, async () => {
      const activeMeta=await kvs.get('project:'+issue.fields.project.id+':'+issue.id);
      if(input.expectedComparison && !sameComparison(input.expectedComparison,comparisonOf(activeMeta))) throw Error('The revision comparison changed. Reopen Import.');
      const home=await kvs.get('board-home:'+issue.id);
      const existingBoard=activeMeta?.boardId || home?.id;
      const lockedMessage='Registered PCB files are immutable. Use a new Jira ticket for a new design.';
      if(existingBoard && (input.newBoard || name==='clear-review')) throw Error(lockedMessage);
      if (name === 'clear-review') {
        const empty = { cleared: true };
        const transaction=kvs.transact();
        await rememberComparison(transaction,issue,await kvs.get('project:'+issue.fields.project.id+':'+issue.id));
        await transaction
          .set('review:' + issue.id, empty)
          .set('artwork:' + issue.id, empty)
          .set('project:' + issue.fields.project.id + ':' + issue.id, empty)
          .execute();
        return panel(issue, client);
      }
      const previous = await review(issue, true, client);
      if (
        previous?.stale && !input.newBoard &&
        (name === 'append-upload' ||
          (name === 'importFromConfluence' && !input.revAAttachmentId && !input.revBAttachmentId))
      )
        throw Error(
          'A loaded source is unavailable. Clear the review or select replacement revisions first.',
        );
      const current = input.newBoard ? {} : previous?.selection || {};
      const { expectedSelection, artworkSlot }=input;
      if (expectedSelection && JSON.stringify(expectedSelection) !== JSON.stringify(previous?.selection || {}))
        throw Error('The review changed. Reopen Import to see the current selection.');
      let library = input.newBoard ? [] : previous?.library || [],
        files = filesFor(issue),
        selection;
      if (name === 'append-upload') {
        selection = appendUpload(current, input);
      } else if (name === 'importFromConfluence') {
        const { files: available, page } = await pageHardware(client, String(input.pageId));
        const find = (id) => {
          const file = available.find((f) => f.attachmentId === String(id) || f.id === id);
          if (!file) throw Error('Choose an attachment from the selected Confluence page.');
          return file.id;
        };
        library = [...new Map([...library, ...available].map((f) => [f.id, f])).values()];
        selection = { ...current };
        for (const [slot, key] of [
          ['a', 'revAAttachmentId'],
          ['b', 'revBAttachmentId'],
        ]) {
          if (input[key] !== undefined) selection[slot] = input[key] ? find(input[key]) : '';
        }
        if (input.gerberAttachmentIds !== undefined) {
          if (!Array.isArray(input.gerberAttachmentIds))
            throw Error('Choose fabrication files from this page.');
          const foreign = [current.art || []].flat().filter((id) => !id.startsWith('cf:' + page.id + ':'));
          selection.art = [...new Set([...foreign, ...input.gerberAttachmentIds.map(find)])];
        }
      } else selection={...current,...Object.fromEntries(['a','b','art'].filter(slot=>Object.hasOwn(input,slot)).map(slot=>[slot,input[slot]]))};
      const selectedIds = new Set(selectionIds(selection));
      library = library.filter((f) => selectedIds.has(f.id));
      const result = await importAttachments(client, [...files, ...library], selection);
      const ids=sourceIds(result.sources);
      if(ids.a && ids.a===ids.b) throw Error('Older and Newer must have different revision content.');
      if(existingBoard) {
        // Current sources may be reordered, but importing a different byte set
        // would replace the ticket's registered design. Historical selections
        // are reopened through the existing permission-checked history resolver.
        const keys = value => [value?.a, value?.b].filter(Boolean).sort();
        const artwork = value => [value?.art || []].flat().sort();
        if(!activeMeta?.ids ||
          JSON.stringify(keys(ids)) !== JSON.stringify(keys(activeMeta.ids)) ||
          (ids.art || null) !== (activeMeta.ids.art || null) ||
          JSON.stringify(keys(result.selection)) !== JSON.stringify(keys(activeMeta.selection)) ||
          JSON.stringify(artwork(result.selection)) !== JSON.stringify(artwork(activeMeta.selection))) throw Error(lockedMessage);
      }
      if (result.boards.a && result.boards.b) {
        const old = new Set(result.boards.a.components.map(c=>c.ref));
        const next = result.boards.b.components;
        const common = next.filter(c=>old.has(c.ref)).length;
        if (common < Math.min(old.size,next.length)*0.5 && input.confirmPair !== true)
          throw Error('These boards share few component references. Confirm the revision pair in Import.');
      }
      await saveReview(
        issue,
        result.selection,
        result.boards,
        differences(result.boards),
        result.sources,
        library,
        ["a","b"].includes(artworkSlot) ? artworkSlot : null,
        {newBoard:input.newBoard===true},
      );
      return panel(await issueInfo(client, issue.key), client);
    }),
  );
// Reopen exact comparisons without rebinding review records. Revalidate bytes and source permissions.
define('select-comparison',(issue,client,input)=>editReview(issue,client,async()=>{
  const meta=await kvs.get('project:'+issue.fields.project.id+':'+issue.id);
  if(input.expectedComparison&&!sameComparison(input.expectedComparison,comparisonOf(meta)))throw Error('The revision comparison changed. Refresh the review.');
  const saved=await kvs.get('comparison:'+issue.id+':'+String(input.comparisonId));
  const row=saved || (comparisonOf(meta)&&comparisonId(comparisonOf(meta))===input.comparisonId?{...meta,comparison:comparisonOf(meta)}:null);
  if(!row || !row.comparison || !(await sourcesVisible(issue,row.selection,row.library,client)))
    throw Error('This saved comparison source is unavailable.');
  const imported=await importAttachments(client,[...filesFor(issue),...(row.library||[])],row.selection);
  await saveReview(issue,imported.selection,imported.boards,differences(imported.boards),imported.sources,row.library||[],null,
    {boardId:row.boardId,expectedIds:row.ids,fabrication:row.fabrication});
  return panel(issue,client);
}));
define('select-revisions',(issue,client,input)=>editReview(issue,client,async()=>{
  const meta=await visibleMetadata(issue,client);
  if(!sameComparison(input.expectedComparison,comparisonOf(meta))) throw Error('The revision comparison changed. Refresh the review.');
  const revisions=await revisionsFor(issue,meta.boardId);
  const historicalSources=(await records('comparison:'+issue.id+':')).filter(row=>row.boardId===meta.boardId).flatMap(row=>row.library||[]);
  const selected={};let library=[];const expectedIds={};const chosen=[];
  for(const slot of ['a','b']) {
    if(!input[slot])continue;
    const row=revisions.find(r=>r.id===input[slot]);
    if(!row)throw Error('Choose revisions registered to this board.');
    selected[slot]=row.source;expectedIds[slot]=row.id;chosen.push(row);
    library.push(...(row.library||[]),...[...(meta.library||[]),...historicalSources].filter(f=>[row.source].flat().includes(f.id)));
  }
  if(chosen.length===2 && chosen.some(row=>!row.registrationVersion) && input.confirmSameBoard!==true)throw Error('Confirm that these older registered revisions belong to the same design before comparing.');
  if(!selected.a&&!selected.b || expectedIds.a && expectedIds.a===expectedIds.b)throw Error('Choose one revision or two different revisions.');
  library=[...new Map(library.map(f=>[f.id,f])).values()];
  if(!(await sourcesVisible(issue,selected,library,client)))throw Error('A saved revision source is unavailable.');
  const imported=await importAttachments(client,[...filesFor(issue),...library],selected);
  await saveReview(issue,imported.selection,imported.boards,differences(imported.boards),imported.sources,library,null,{boardId:meta.boardId,expectedIds});
  return panel(issue,client);
}));
define('task-options',async(issue,client)=>taskOptions(client,issue));
define('assignees',async(issue,client,input)=>{const q=String(input.query||'').trim();if(q.length<2)return [];return (await json(client,route`/rest/api/3/user/assignable/search?project=${issue.fields.project.key}&query=${q}&maxResults=15`)).map(u=>({accountId:u.accountId,name:u.displayName}));});
define('pin', async (issue, client, input, context) =>
  {const stored=await current(issue,client);return newPin(issue,client,{...input,expectedComparison:input.expectedComparison||comparisonOf(stored)},stored.boards,'jira',context.accountId);},
);
define('task', async (issue, client, input, context) =>
  editReview(issue,client,async()=>newTask(issue, client, client, input, (await current(issue, client)).boards,
    await installationSites(client,context))),
);
define('resolve', async (issue, client, input) => {
  await requirePermission(client, issue.key, ['EDIT_ISSUES']);
  const identity = await comparisonIdentity(issue,input);
  await current(issue, client);
  const key = pinKey(issue.id, Number(input.number)),
    pin = await kvs.get(key);
  if (!pin) throw Error('Review pin no longer exists.');
  if(!sameComparison(pin.comparison,identity) || ![identity.a,identity.b,identity.art].includes(pin.revisionId)) throw Error('This comment belongs to another comparison.');
  const saved={...pin,resolved:input.resolved!==false};
  await kvs.set(key,saved);
  return saved;
});
export const handler = resolver.getDefinitions();

// Shared entry point for the seven tool definitions on both the agent and the MCP module.
async function executeAction(name, input, context) {
  let resolvedIssueKey;
  try {
    const guard = permissionClient(context),
      client = actionClient();
    const read = ['release','summary','health','diff'].includes(name);
    const jira = read ? input.context?.jira : null;
    const explicitKey = String(input.issueKey ?? '').trim();
    const contextKey = jiraIssuePattern.test(jira?.issueKey || '') ? jira.issueKey : jira?.issueId;
    const useContext = !explicitKey || (!!jira && !jiraIssuePattern.test(explicitKey));
    const reference = (useContext ? contextKey : explicitKey) || '';
    if (!reference) throw problem('CHOOSE_BOARD','Give the Jira issue key for the board, or open GerberLens on that issue.');
    let visible = await issueInfo(guard,reference,{allowId:useContext && !!jira});
    resolvedIssueKey=visible.key;
    if (useContext && !input.comparisonId && !input.expectedComparisonId && !input.expectedBoardId && !input.expectedBaseline && !input.expectedCandidate && !input.expectedArtwork && read && !(await kvs.get('project:'+visible.fields.project.id+':'+visible.id)) && !filesFor(visible).length) {
      const choices = await contextBoards(visible,guard,context);
      if(choices.length>1) return {code:'CHOOSE_BOARD',issueKey:visible.key,choices:choices.map(b=>b.key),error:'Choose a Jira issue with a registered board.'};
      if(choices.length===1) { visible=choices[0]; resolvedIssueKey=visible.key; }
      else if(name==='release') {
        const sites=await installationSites(guard,context,true);
        const {pages}=await listSources(visible,guard,{},context,sites);
        const sources=[];
        for(const page of pages.slice(0,8)){
          const {files}=await pageHardware(guard,page.id);
          sources.push({pageId:page.id,title:page.title,url:websiteLink(sites.confluence,confluencePagePath(page.id)),files:files.map(f=>f.name)});
        }
        return {schemaVersion:2,issueKey:visible.key,issueUrl:websiteLink(sites.jira,jiraPath(visible.key)),sources,next:importHelp};
      }
    }
    const issue = visible;
    if (input.projectKey && issue.fields.project.key.toUpperCase() !== String(input.projectKey).toUpperCase())
      throw Error('The board review belongs to a different project.');
    if (name === 'release') {
      const report=await releaseReport(visible,guard,input);
      const sites=await installationSites(guard,context);
      return {...report,issueUrl:websiteLink(sites.jira,jiraPath(issue.key)),comparisonId:comparisonId(report.comparison),changes:samplePage(report.changes),
        findings:samplePage(report.findings,0,12),legacyRequirements:samplePage(report.legacyRequirements,0,12),
        legacyEvidence:[],legacySubmissions:[],submissions:samplePage(report.submissions,0,12)};
    }
    if (name === 'submit') {
      await requirePermission(guard, issue.key, ['EDIT_ISSUES']);
      if (input.confirmed !== true) throw Error('Confirm submission with the engineer first.');
      const report = await releaseReport(visible,guard,input);
      if(input.comparisonId)throw Error('Select the target comparison before submitting evidence.');
      const finding = report.findings.find(f=>f.contract.id === input.contract && f.contract.version === input.contractVersion);
      if (!finding || input.revision !== report.current) throw Error('Refresh the contract and target revision.');
      const reference = text(input.reference,'a verification artifact reference',500);
      const observation = text(input.observation,'a test result and its limitations',1000);
      const row = {boardId:report.boardId,revision:report.current,contract:finding.contract.id,version:finding.contract.version,
        reference,observation,reviewer:context.principal?.accountId || context.accountId,status:'Pending human review'};
      const key = 'submission:' + issue.id + ':' + hash(JSON.stringify(row));
      try {await kvs.set(key,{...row,submittedAt:new Date().toISOString()},{keyPolicy:'FAIL_IF_EXISTS'});}
      catch(error){if (!(await kvs.get(key))) throw error;}
      return {schemaVersion:2,revision:report.current,boardId:report.boardId,status:row.status};
    }
    if(input.comparisonId && !['summary','diff','health'].includes(name))throw Error('Select the target comparison before editing it.');
    const offset = Number.isSafeInteger(input.offset) ? Math.max(0, input.offset) : 0;
    const ref = typeof input.componentRef === 'string' ? input.componentRef.trim().toUpperCase() : '';
    const { boards, library = [], ids, boardId } = input.comparisonId ? await historicalReview(visible,guard,input.comparisonId) : await current(
      issue,
      client,
      !jira && ['summary', 'diff', 'health'].includes(name),
      guard,
    );
    const sites=await installationSites(guard,context,library.length>0 || input.includeContext===true);
    const issueUrl=websiteLink(sites.jira,jiraPath(issue.key));
    const releaseFiles = library.slice(0,12).map(({ pageTitle, pageId, name, version }) => ({
      pageTitle,
      pageUrl:websiteLink(sites.confluence,confluencePagePath(pageId)),
      name,
      version,
    }));
    const comparison=comparisonOf({boardId,ids});
    assertExpected(input,comparison,ids);
    const provenance = {schemaVersion:3,issueUrl,registered:!!comparison,comparison,comparisonId:comparison?comparisonId(comparison):null,revisionFiles:{baseline:boards.a?.name || null,candidate:boards.b?.name || null,fabrication:boards.art?.name || null}};
    const requestedRef = ref || null;
    if (requestedRef && requestedRef !== 'BOARD' && ['summary','diff','health'].includes(name)) {
      const keys = [...new Set(refs(boards).map(component => component.ref.toUpperCase()))];
      if (!keys.includes(requestedRef) && keys.length) {
        const matches = keys.filter(key => key.startsWith(requestedRef));
        throw problem(matches.length > 1 ? 'AMBIGUOUS_COMPONENT' : 'UNKNOWN_COMPONENT',
          'Use an exact component reference.' + (matches.length ? ' Matches: ' + matches.slice(0, 12).join(', ') : ''));
      }
    }
    const selectedChanges=()=>differences(boards).filter(c=>!requestedRef || c.ref.toUpperCase()===requestedRef);
    const slot = name==='summary' && ['a','b','art'].includes(input.revisionSlot) ? input.revisionSlot : null;
    if (slot && !boards[slot]) throw problem('REVISION_UNAVAILABLE','That revision slot is unavailable.');
    const board = slot ? boards[slot] : active(boards);
    if (board.format === 'gerber' && ['pin', 'task'].includes(name))
      throw problem(
        'NO_COMPONENTS',
        'Gerber artwork has no component references. Import a KiCad board to target a component.',
      );
    if (name === 'summary') {
      const pins=await pinsFor(issue.id);
      let componentEvidence;
      if(requestedRef){
        const details=Object.fromEntries(['a','b'].map(slot=>[slot,boards[slot]?.components.find(c=>c.ref.toUpperCase()===requestedRef)||null]));
        const compact=c=>c?{ref:c.ref,value:c.value,part:c.part,footprint:c.footprint,positionMm:[c.x,c.y],rotation:c.rotation,layer:c.layer,pads:samplePage(c.pads,offset,128).map(p=>({pin:p.pin,net:p.net,function:p.function})),padPage:paging(c.pads.length,offset,128)}:null;
        componentEvidence = {componentRef:requestedRef,baseline:compact(details.a),candidate:compact(details.b),changes:samplePage(selectedChanges(),offset),available:!!(details.a||details.b)};
      }
      const { bom, openPins, ...details } = boardSummary(board,pins.filter(p=>sameComparison(p.comparison,comparison)));
      const components = board.components;
      return {
        issueKey: issue.key,
        ...(releaseFiles.length ? { releaseFiles:releaseFiles.slice(0, 12) } : {}),
        ...provenance,
        ...details,
        bom:samplePage(bom,offset).map(row=>({...row,refs:row.refs.slice(0,40)})),
        bomPage:paging(bom.length,offset),
        openPins:samplePage(openPins,offset,20),
        components:samplePage(components,offset).map(({ref,value,footprint})=>({ref,value,footprint})),
        componentPage:paging(components.length,offset),
        componentSource:{slot:slot || (boards.b?'b':boards.a?'a':'art'),revision:slot ? ids?.[slot] : ids?.b||ids?.a||ids?.art},
        comparisons:(await historyFor(issue,guard,await kvs.get('project:'+issue.fields.project.id+':'+issue.id))).slice(0,20),
        ...(componentEvidence ? {componentEvidence} : {}),
        ...(board.format === 'gerber'
          ? { connectivityAvailable:false, layers: board.layers.map(({ name, layer, coordinatesVerified }) => ({ name, layer, coordinatesVerified:coordinatesVerified ?? null })) }
          : {}),
      };
    }
    if (name === 'diff') {
      if (!boards.a || !boards.b)
        throw problem('TWO_REVISIONS_REQUIRED', 'Import both KiCad revisions to compare their components.');
      const changes = selectedChanges();
      return {
        issueKey: issue.key,
        from: boards.a.name,
        to: boards.b.name,
        ...(releaseFiles.length ? { releaseFiles } : {}),
        ...provenance,
        changes: samplePage(changes,offset),
        changePage:paging(changes.length,offset),
        ...(requestedRef ? {componentChanges:samplePage(changes,offset)} : {}),
      };
    }
    if (name === 'health') {
      const related=relatedIssues(client,guard,issue);
      const scoped=await scopedWork(issue,guard,comparison,related);
      const scopedLinked = scoped.health.linked.filter(item => !requestedRef || item.refs.includes(requestedRef));
      const visibleLinked = samplePage(scopedLinked,offset,20).map(item=>({...item,url:websiteLink(sites.jira,jiraPath(item.key))}));
      const visibleKeys = new Set(visibleLinked.map(item => item.key));
      const health = {linked:visibleLinked,byRef:Object.fromEntries(Object.entries(scoped.health.byRef)
        .filter(([key]) => !requestedRef || key === requestedRef)
        .map(([key,value])=>[key,{keys:value.keys.filter(key=>visibleKeys.has(key))}]).filter(([,value])=>value.keys.length))};
      const comments = (await pinsFor(issue.id)).filter(pin => sameComparison(pin.comparison,comparison) && (!requestedRef || pin.componentRef === requestedRef));
      const parts = new Map(
        refs(boards)
          .reverse()
          .map((c) => [c.ref, c]),
      );
      const affected = Object.keys(health.byRef).map((ref) => ({
        ref,
        value: parts.get(ref)?.value,
        ...health.byRef[ref],
      }));
      return {
        issueKey: issue.key,
        projectKey: issue.fields.project.key,
        format: board.format,
        componentCount: board.components.length,
        ...provenance,
        ...health,
        affected,
        reviewTasks:visibleLinked, linkedWorkPage:paging(scopedLinked.length,offset,20),
        comments:samplePage(comments,offset,20),commentPage:paging(comments.length,offset,20),
        generalJiraWork:samplePage(scoped.general,offset,20).map(({status,...work})=>({...work,url:websiteLink(sites.jira,jiraPath(work.key))})),
        jiraStatusSource:statusSource,statusReadAt:new Date().toISOString(),
        parent:{key:issue.key,url:issueUrl,status:visible.fields.status?.name || 'Unknown'},
        matchNote:'Only explicit associations to the ordered comparison are PCB review work. General Jira work has an earlier or unspecified comparison. Jira status is not engineering approval.',
        ...(input.includeContext === true ? {discussionContext:await discussionContext(issue,guard,{linked:scopedLinked},library,requestedRef,context,sites)} : {}),
      };
    }
    const identity = await comparisonIdentity(issue,{...input,expectedComparison:comparison || input.expectedComparison});
    const scopedInput = {...input,expectedComparison:identity};
    const c = component(boards, input.componentRef);
    const changes = differences(boards).filter((d) => d.ref === c.ref);
    const commentSlot = input.revision || (boards.b?.components.some(part => part.ref === c.ref) ? 'b' : 'a');
    if (name === 'pin' && (!['a','b'].includes(commentSlot) || !identity[commentSlot] ||
        !boards[commentSlot]?.components.some(part => part.ref === c.ref)))
      throw problem('REVISION_UNAVAILABLE','Choose a registered revision containing this component.');
    const proposed = name === 'pin' ? { type:'comment', note:text(input.note,'a comment',1500),
      revisionSlot:commentSlot,revision:identity[commentSlot] } : {
      type:'jira-task',summary:text(input.summary,'a Jira title',240),description:text(input.description,'a Jira description',4000),
    };
    if (input.confirmed !== true || !input.expectedComparisonId)
      return {code:'CONFIRMATION_REQUIRED',issueKey:issue.key,...provenance,proposed:{...proposed,componentRef:c.ref},
        next:'Show this proposal to the user. After approval, repeat with confirmed=true and expectedComparisonId.'};
    const result =
      name === 'pin'
        ? await newPin(issue, guard, {...scopedInput,revision:commentSlot}, boards, 'rovo',context.principal?.accountId||context.accountId)
        : await editReview(issue,guard,async()=>newTask(issue, client, guard, scopedInput, (await current(issue,client,false,guard)).boards, sites));
    return {
      ...result,
      ...provenance,
      issueKey: issue.key,
      componentRef: c.ref,
      value: c.value,
      changes,
    };
  } catch (error) {
    return {
      error: error.message,
      code: error.code || (error.status ? 'JIRA_' + error.status : 'REVIEW_ERROR'),
      issueKey: resolvedIssueKey || input?.issueKey || null,
    };
  }
}
async function action(name,input,context) {
  const invocationId=randomUUID();
  const started=performance.now();
  const result=await executeAction(name,input,context);
  console.info(JSON.stringify({event:'gerberlens-action',action:name,invocationId,outcome:result.error?'error':'success',durationMs:Math.round(performance.now()-started)}));
  return {...result,invocationId};
}
export const summary = (input, context) => action('summary', input, context);
export const diff = (input, context) => action('diff', input, context);
export const health = (input, context) => action('health', input, context);
export const pin = (input, context) => action('pin', input, context);
export const task = (input, context) => action('task', input, context);

export const release = (input, context) => action('release', input, context);

export const submit = (input,context) => action('submit',input,context);
