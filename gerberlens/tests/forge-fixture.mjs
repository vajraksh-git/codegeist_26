import { readFile } from 'node:fs/promises';
import { registerHooks, createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const Resolver = require('@forge/resolver').default;
export let failAssociation=false,failPin=false;
export function failNextPin(){failPin=true;}
export function failNextAssociation(){failAssociation=true;}
const rows = new Map(),
  calls = [],
  files = new Map(),
  tasks = [];
export const libraryFiles = new Map();
export const additionalIssues=new Map();
export function seedLinkedIssue(key='HW-22',id='1022') {
  const record={id,key,self:'https://api.atlassian.com/ex/jira/fixture/rest/api/3/issue/'+id,
    fields:{project:{id:'100',key:'HW'},summary:'Confluence PCB '+key,issuetype:{subtask:false},attachment:[]}};
  additionalIssues.set(key,record);
  return record;
}
let canReadLibrary = true, restDelayMs = 0;
const pause = () => new Promise(resolve => setTimeout(resolve, restDelayMs));
export async function seedLibrary() {
  for (const [id, name] of [
    ['att11', 'PowerCtrl_RevA.kicad_pcb'],
    ['att12', 'PowerCtrl_RevB.kicad_pcb'],
    ['att13', 'PowerCtrl_Profile.gko'],
  ]) {
    const bytes = await readFile(new URL('../samples/' + name, import.meta.url));
    libraryFiles.set(id, {
      id,
      title: name,
      pageId: '71',
      fileSize: bytes.length,
      version: { number: 2 },
      bytes,
    });
  }
}
let allow = true,
  loseReply = false,
  rejectSub = false,
  subAvailable = true;
const issue = {
  id: '1001',
  key: 'HW-1',
  self: 'https://api.atlassian.com/ex/jira/fixture/rest/api/3/issue/1001',
  fields: { project: { id: '100', key: 'HW' }, issuetype: { subtask: false }, attachment: [] },
};
export const visibleBug = {
  id: '1002',
  key: 'HW-2',
  fields: {
    summary: 'U1 needs a pinout check',
    issuetype: { name: 'Bug' },
    status: { name: 'Open', statusCategory: { key: 'new' } },
  },
};
const unrelatedBug = {
  ...visibleBug,
  id: '1004',
  key: 'HW-4',
  fields: { ...visibleBug.fields, summary: 'U1 issue on HW-10' },
};
const secretBug = { ...visibleBug, id: '1003', key: 'HW-3' };
const reply = (v, status = 200) => Response.json(v, { status });
export const storageReads = [];
const kvs = {
  async get(k) {
    const value=rows.get(k);
    storageReads.push({key:k,bytes:Buffer.byteLength(JSON.stringify(value ?? null))});
    return structuredClone(value);
  },
  async set(k, v, opt) {
    if(failPin&&k.startsWith('pin:')){failPin=false;throw Error('Comment storage failed');}
    if (Buffer.byteLength(JSON.stringify(v)) > 240 * 1024) throw Error('KVS value limit');
    if (opt?.keyPolicy === 'FAIL_IF_EXISTS' && rows.has(k)) throw Error('exists');
    rows.set(k, structuredClone(v));
  },
  async delete(k) {
    rows.delete(k);
  },
  query() {
    let prefix;
    return {
      where(_, p) {
        prefix = p;
        return this;
      },
      limit() {
        return this;
      },
      async getMany() {
        storageReads.push({key:prefix,query:true,bytes:0});
        return {
          results: [...rows].filter(([k]) => k.startsWith(prefix)).map(([key, value]) => ({ key, value })),
        };
      },
    };
  },
  transact() {
    const entries = [],deletes=[];
    return {
      delete(k){deletes.push(k);return this;},
      set(k, v) {
        entries.push([k, v]);
        return this;
      },
      async execute() {
        if(failAssociation&&entries.some(([k])=>k.startsWith('review-work:'))){failAssociation=false;throw Error('Association write failed');}
        entries.forEach(([k, v]) => rows.set(k, v));
        deletes.forEach(k=>rows.delete(k));
      },
    };
  },
};
function client(actor) {
  return {
    async requestConfluence(path) {
      calls.push([actor, path]);
      if(restDelayMs) await pause();
      if (!canReadLibrary && actor !== 'app') return reply({}, 403);
      const url = new URL(path, 'https://jira.invalid');
      if (url.pathname === '/wiki/api/v2/pages/71' && url.searchParams.has('body-format')) {
        const spec = {schema:'gerberlens.contract.v1',board:issue.key,boardId:rows.get('project:'+issue.fields.project.id+':'+issue.id)?.boardId,ref:'J1',type:'placement',expected:[9,24],tolerance:0.5};
        const doc = {type:'doc',content:[{type:'codeBlock',content:[{type:'text',text:JSON.stringify(spec)}]}]};
        return reply({id:'71',title:'Robot enclosure',version:{number:2},body:{atlas_doc_format:{value:JSON.stringify(doc)}}});
      }
      if (url.pathname === '/wiki/api/v2/pages/71') return reply({ id: '71', title: 'Power release' });
      if (url.pathname === '/wiki/rest/api/search')
        return reply({
          results: url.searchParams.get('cql').includes('Power')
            ? [{ content: { type: 'page', title: 'Power release', id: '71' } }]
            : [],
        });
      if (url.pathname === '/wiki/api/v2/pages/71/attachments') {
        const all = [...libraryFiles.values()].map(({ bytes, ...meta }) => meta);
        return url.searchParams.has('cursor')
          ? reply({ results: all.slice(1) })
          : reply({ results: all.slice(0, 1), _links: { next: '?cursor=next' } });
      }
      const id = url.pathname.match(
        /^\/wiki\/rest\/api\/content\/71\/child\/attachment\/(att\d+)\/download$/,
      )?.[1];
      const item = libraryFiles.get(id);
      return item && url.searchParams.get('version') === '2' ? new Response(item.bytes) : reply({}, 404);
    },
    async requestJira(path, opts = {}) {
      calls.push([actor, path]);
      if(restDelayMs) await pause();
      const url = new URL(path, 'https://jira.invalid'),
        endpoint = url.pathname.slice('/rest/api/3/'.length);
      if(endpoint==='serverInfo')return reply({baseUrl:'https://jira.invalid'});
      if(endpoint==='myself')return reply({displayName:'Fixture reviewer'});
      if(endpoint==='user/assignable/search')return reply([{accountId:'fixture-assignee',displayName:'Fixture Assignee'}]);
      if(/issue\/createmeta\/[^/]+\/issuetypes\/[^/]+$/.test(endpoint))return reply({fields:[{fieldId:'priority',allowedValues:[{id:'1',name:'High'}]},{fieldId:'assignee'}],total:2});
      if (endpoint === 'issue/HW-1/remotelink' || /^issue\/HW-22\/remotelink$/.test(endpoint))
        return reply([
          { object: { url: 'https://jira.invalid/wiki/spaces/HW/pages/71/Power' } },
          { object: { url: 'https://other.invalid/wiki/spaces/HW/pages/72/Other' } },
        ]);
      if (['issue/HW-1/comment','issue/HW-2/comment'].includes(endpoint))
        return allow ? reply({total:1,comments:[{id:'123',created:'2026-01-01',body:{type:'doc',content:[{type:'paragraph',content:[{type:'text',text:'Review U1 routing; rationale not recorded.'}]}]}}]}) : reply({},404);
      if (endpoint === 'issue/HW-1' || endpoint === 'issue/1001') return allow ? reply(issue) : reply({}, 404);
      const lookup=endpoint.replace(/^issue\//,'');
      const extra=additionalIssues.get(lookup)||[...additionalIssues.values()].find(record=>record.id===lookup);
      if(extra)return allow?reply(extra):reply({},404);
      if (endpoint === 'issue/HW-2') return allow ? reply(visibleBug) : reply({},404);
      if (endpoint === 'issueLink') return new Response(null,{status:201});
      const task = tasks.find(t=>endpoint==='issue/'+t.key);
      if(task) return allow ? reply({...task,fields:{...task.fields,status:task.fields.status||{name:'To Do',statusCategory:{key:'new'}}}}) : reply({},404);
      if (endpoint === 'mypermissions')
        return reply({
          permissions: Object.fromEntries(
            url.searchParams
              .get('permissions')
              .split(',')
              .map((p) => [p, { havePermission: allow }]),
          ),
        });
      if (/^issue\/[^/]+\/attachments$/.test(endpoint)) {
        const targetKey=endpoint.split('/')[1],target=targetKey===issue.key?issue:additionalIssues.get(targetKey);
        if(!target||!allow)return reply({},404);
        const form = await new Response(opts.body, { headers: opts.headers }).formData(),
          added = [];
        for (const f of form.getAll('file')) {
          const id = String(100 + files.size),
            bytes = Buffer.from(await f.arrayBuffer());
          files.set(id, bytes);
          added.push({ id, filename: f.name, size: bytes.length });
        }
        target.fields.attachment.push(...added);
        return reply(added);
      }
      if (endpoint.startsWith('attachment/content/'))
        return new Response(files.get(endpoint.split('/').at(-1)));
      const body = opts.body ? JSON.parse(opts.body) : null;
      if (endpoint === 'search/jql') {
        if (body.jql.startsWith('id in'))
          return reply({ issues: [issue, visibleBug,...additionalIssues.values(),...tasks].map(({ id }) => ({ id })) });
        if (body.jql.startsWith('parent')) {
          if (body.properties) return reply({ issues: tasks });
          const parent=body.jql.match(/^parent = ([A-Z0-9_-]+) OR/)?.[1];
          const linked=parent==='HW-1'?[visibleBug]:[];
          linked.push(...tasks.filter(t=>t.fields.parent?.key===parent).map(t=>({...t,fields:{...t.fields,status:{name:'To Do',statusCategory:{key:'new'}}}})));
          if (linked.length && actor === 'app') linked.push(secretBug);
          return reply({ issues: linked });
        }
        if (!body.nextPageToken) return reply({ issues: [issue], nextPageToken: 'second-page' });
        return reply({
          issues: actor === 'app' ? [visibleBug, secretBug, unrelatedBug] : [visibleBug, unrelatedBug],
        });
      }
      if (endpoint.startsWith('issue/createmeta/'))
        return reply({
          total: subAvailable ? 2 : 1,
          issueTypes: [
            ...(subAvailable ? [{ id: '5', name: 'Review subtask', subtask: true }] : []),
            { id: '7', name: 'Task', subtask: false },
          ],
        });
      if (endpoint === 'issueLinkType') return reply({ issueLinkTypes: [{ name: 'Relates' }] });
      if (endpoint === 'issue') {
        if (rejectSub && body.fields.parent) return reply({ errors: { parent: 'Parent not allowed' } }, 400);
        const key = 'HW-' + (10 + tasks.length);
        tasks.push({
          key,id:String(3000+tasks.length),
          fields: body.fields,
          update: body.update,
          properties: Object.fromEntries(body.properties.map((p) => [p.key, p.value])),
        });
        if (loseReply) throw Error('Connection closed after Jira accepted the request');
        return reply({ key }, 201);
      }
      throw Error('Unexpected endpoint ' + endpoint);
    },
  };
}
globalThis.fixture = {
  kvs,
  Resolver,
  api: { asUser: (id) => client(id ? 'actor:' + id : 'user'), asApp: () => client('app') },
};
const modules = {
  '@forge/kvs': 'export const kvs=globalThis.fixture.kvs; export const WhereConditions={beginsWith:x=>x};',
  '@forge/resolver': 'export default globalThis.fixture.Resolver;',
  '@forge/api':
    'export default globalThis.fixture.api; export const route=(s,...v)=>s.reduce((out,part,i)=>out+part+(i<v.length?encodeURIComponent(v[i]):""),"");',
};
registerHooks({
  resolve(spec, context, next) {
    if (Object.hasOwn(modules, spec))
      return { url: 'data:text/javascript,' + encodeURIComponent(modules[spec]), shortCircuit: true };
    const result = next(spec, context);
    if (result.url.startsWith(new URL('../src/', import.meta.url).href) && result.url.endsWith('.js'))
      return { ...result, format: 'module' };
    return result;
  },
});
const api = await import('../src/index.js');
const ctx = { principal: { accountId: 'actor-id' } };
const panel = async(functionKey, payload = {}, projectOnly = false, issueContext = issue.key, modalBoardKey, actorId='actor-id') => {
  if(functionKey==='fixture-import'){
    const selection={};
    for(const [slot,name] of Object.entries({a:'PowerCtrl_RevA.kicad_pcb',b:'PowerCtrl_RevB.kicad_pcb',art:'PowerCtrl_Profile.gko'})){
      const bytes=await readFile(new URL('../samples/'+name,import.meta.url));
      let file=issue.fields.attachment.find(f=>f.filename===name&&files.get(f.id)?.equals(bytes));
      if(!file){const id=String(100+files.size);files.set(id,bytes);file={id,filename:name,size:bytes.length};issue.fields.attachment.push(file);}
      selection[slot]=file.id;
    }
    functionKey='import';payload={...selection,artworkSlot:'b'};
  }
  return api.handler(
    {
      call: { functionKey, payload },
      context: {
        accountId:actorId,
        siteUrl: 'https://jira.invalid',
        extension: { project: issue.fields.project, ...(projectOnly ? {} : { issue: { key: issueContext },
          ...(modalBoardKey ? {modal:{boardKey:modalBoardKey}} : {}) }) },
      },
    },
    {principal:{accountId:actorId}},
  );
};

export { api, ctx, issue, files, tasks, calls, panel };
export function configure(options) {
  canReadLibrary = options.canReadLibrary ?? canReadLibrary;
  restDelayMs = options.restDelayMs ?? restDelayMs;
  allow = options.allow ?? allow;
  loseReply = options.loseReply ?? loseReply;
  subAvailable = options.subAvailable ?? subAvailable;
  rejectSub = options.rejectSub ?? rejectSub;
}
export function reset() {
  failAssociation=false;failPin=false;
  libraryFiles.clear();
  additionalIssues.clear();
  canReadLibrary = true;
  restDelayMs = 0;
  rows.clear();
  calls.length = 0;
  files.clear();
  tasks.length = 0;
  issue.fields.attachment = [];
  delete visibleBug.fields.description;
  allow = true;
  loseReply = false;
  rejectSub = false;
  subAvailable = true;
}

// Existing success-path tests model a user reviewing a preview before approval.
export async function confirmedWrite(tool,input,context) {
  const proposal=await tool(input,context);
  if(proposal.code!=='CONFIRMATION_REQUIRED') return proposal;
  return tool({...input,confirmed:true,expectedComparisonId:proposal.comparisonId},context);
}
