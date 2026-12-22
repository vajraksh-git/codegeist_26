import api, { route } from '@forge/api';
import { randomUUID } from 'node:crypto';
import { MAX_FILE, supported, isBoard, parseFile, combineArtwork } from './pcb/import.mjs';
import { readLibraryFile } from './confluence.js';
import { jiraIssuePattern } from './navigation.mjs';

export const uiClient = () => api.asUser();
export const actionClient = () => api.asApp();
// Use only the account ID in Forge's invocation context for the read-only access check.
// Offline impersonation avoids the separate interactive consent entry needed by online asUser().
export function permissionClient(context) {
  const accountId = context?.principal?.accountId || context?.accountId;
  if (!accountId) throw Error('GerberLens needs an authenticated Jira user.');
  return api.asUser(accountId);
}
export async function json(client, path, options) {
  const res = await client.requestJira(path, options);
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    const details = [...(body.errorMessages || []), ...Object.values(body.errors || {})].join(' ');
    const error = Error(
      'Jira ' + res.status + (details ? ' · ' + details : ' · Request could not be completed.'),
    );
    error.status = res.status;
    error.definite = res.status >= 400 && res.status < 500;
    throw error;
  }
  return res.status === 204 ? null : res.json();
}
const post = (body) => ({
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
});
export function issueInfo(client, key, { allowId = false } = {}) {
  if (!jiraIssuePattern.test(key || '') && !(allowId && /^[1-9]\d*$/.test(key || '')))
    throw Error('Enter a Jira issue key such as HW-12.');
  return json(client, route`/rest/api/3/issue/${key}?fields=project,attachment,issuetype,security,description,parent,issuelinks,summary,status`);
}
export async function requirePermission(client, key, permissions) {
  const result = await json(
    client,
    route`/rest/api/3/mypermissions?issueKey=${key}&permissions=${permissions.join(',')}`,
  );
  if (permissions.some((p) => !result.permissions[p]?.havePermission))
    throw Object.assign(Error('Jira permission required: ' + permissions.join(', ')), { definite: true });
}
export function filesFor(issue) {
  return (issue.fields.attachment || [])
    .filter((a) => supported(a.filename))
    .map((a) => ({ id: String(a.id), name: a.filename, size: a.size }));
}
export async function readAttachment(client, attachment) {
  if (attachment.size > MAX_FILE) throw Error(attachment.name + ' exceeds the 12 MiB import limit.');
  const response = await client.requestJira(
    route`/rest/api/3/attachment/content/${attachment.id}?redirect=false`,
  );
  if (!response.ok) throw Error('Could not read ' + attachment.name + ' (Jira ' + response.status + ').');
  return Buffer.from(await response.arrayBuffer());
}
export async function importAttachments(client, files, input, { includeModels = true } = {}) {
  const selection = {},
    sources = {},
    boards = {};
  let sourceBytes = 0;
  for (const slot of ['a', 'b', 'art']) {
    if (!input?.[slot]) continue;
    const ids = [...new Set([input[slot]].flat().map(String))];
    if (!ids.length) continue;
    if (ids.length > (slot === 'art' ? 32 : 1)) throw Error('Too many attachments for the selected slot.');
    const parts = [],
      originals = [];
    for (const id of ids) {
      const file = files.find((f) => f.id === id);
      if (!file || (!/\.zip$/i.test(file.name)&&isBoard(file.name)!==(slot!=='art')))
        throw Error('Choose a valid issue attachment for each slot.');
      if (Object.values(selection).flat().includes(id))
        throw Error('Choose different attachments for Rev A and Rev B.');
      sourceBytes += file.size;
      if (sourceBytes > 24 * 1024 * 1024) throw Error('Select up to 24 MiB of attachments per review.');
      const bytes = file.pageId ? await readLibraryFile(client, file) : await readAttachment(client, file);
      if (includeModels) {const model=await parseFile(file.name,bytes);if((model.format==='kicad')!==(slot!=='art'))throw Error('Choose a PCB document for Older/Newer or fabrication artwork for the fabrication slot.');parts.push(model);}
      originals.push({ name: file.name, data: bytes.toString('base64') });
    }
    if (includeModels) boards[slot] = slot === 'art' ? combineArtwork(parts) : parts[0];
    sources[slot] = originals.length === 1 ? originals[0] : originals;
    selection[slot] = ids.length === 1 ? ids[0] : ids;
  }
  if (!Object.keys(selection).length) throw Error('Select at least one hardware attachment.');
  return { boards, selection, sources };
}
export async function attachFiles(client, issue, entries) {
  const boundary = 'gerberlens-' + randomUUID(),
    parts = [];
  for (const { name, bytes } of entries) {
    parts.push(
      Buffer.from(
        '--' +
          boundary +
          '\r\nContent-Disposition: form-data; name="file"; filename="' +
          name +
          '"\r\nContent-Type: application/octet-stream\r\n\r\n',
      ),
      bytes,
      Buffer.from('\r\n'),
    );
  }
  parts.push(Buffer.from('--' + boundary + '--\r\n'));
  return json(client, route`/rest/api/3/issue/${issue.key}/attachments`, {
    method: 'POST',
    headers: { 'X-Atlassian-Token': 'no-check', 'Content-Type': 'multipart/form-data; boundary=' + boundary },
    body: Buffer.concat(parts),
  });
}
export async function* searchPages(client, jql, fields) {
  let nextPageToken;
  do {
    const result = await json(
      client,
      route`/rest/api/3/search/jql`,
      post({ jql, fields, maxResults: 100, ...(nextPageToken ? { nextPageToken } : {}) }),
    );
    yield result.issues;
    nextPageToken = result.nextPageToken;
  } while (nextPageToken);
}
async function visibleIssues(client, guard, jql, fields) {
  const issues = [];
  // For external actions intersect app-visible results with caller-visible issue IDs, including issue security.
  for await (const page of searchPages(client, jql, fields)) {
    if (client === guard || !page.length) issues.push(...page);
    else {
      const ids = new Set();
      for await (const visible of searchPages(
        guard,
        'id in (' + page.map((i) => Number(i.id)).join(',') + ')',
        [],
      )) {
        visible.forEach((i) => ids.add(String(i.id)));
      }
      issues.push(...page.filter((i) => ids.has(String(i.id))));
    }
  }
  return issues;
}
const healthFields = ['summary', 'description', 'status', 'issuetype', 'priority', 'labels', 'parent'];
export function projectIssues(client, guard, projectId, includeAttachments = false) {
  return visibleIssues(
    client,
    guard,
    'project = ' + Number(projectId) + ' ORDER BY key',
    includeAttachments ? [...healthFields, 'attachment'] : healthFields,
  );
}
export function relatedIssues(client,guard,issue) {
  const key=issue.key;
  return visibleIssues(client,guard,'parent = '+key+' OR issue in linkedIssues("'+key+'") ORDER BY key',healthFields);
}
export async function createTypes(client, projectId) {
  const types = [];
  for (let startAt = 0; ; ) {
    const page = await json(
      client,
      route`/rest/api/3/issue/createmeta/${projectId}/issuetypes?startAt=${startAt}&maxResults=50`,
    );
    const rows = page.issueTypes || page.values || [];
    types.push(...rows);
    startAt += rows.length;
    if (!rows.length || page.isLast || startAt >= page.total || (!page.total && rows.length < 50)) break;
  }
  return types;
}
export async function taskOptions(client,issue) {
  const types=await createTypes(client,issue.fields.project.id);
  const preferred=types.find(t=>t.subtask&&!issue.fields.issuetype.subtask)||types.find(t=>!t.subtask&&/^task$/i.test(t.name))||types.find(t=>!t.subtask&&(t.hierarchyLevel??0)===0);
  if(!preferred)throw Error('No supported Jira issue type is available.');
  const fields=[];
  for(let startAt=0;;){
    const page=await json(client,route`/rest/api/3/issue/createmeta/${issue.fields.project.id}/issuetypes/${preferred.id}?startAt=${startAt}&maxResults=50`);
    const rows=page.fields||page.values||[];fields.push(...rows);startAt+=rows.length;
    if(!rows.length||page.isLast||startAt>=page.total||(!page.total&&rows.length<50))break;
  }
  const priority=fields.find(f=>(f.fieldId||f.key)==='priority');
  return {type:preferred.name,parent:issue.key,priorities:(priority?.allowedValues||[]).map(p=>({id:p.id,name:p.name})),assigneeAvailable:fields.some(f=>(f.fieldId||f.key)==='assignee')};
}
export async function createFollowup(client, guard, issue, input, changes, markSubmitted) {
  const types = await createTypes(client, issue.fields.project.id);
  const choices = [];
  const sub = types.find((t) => t.subtask);
  if (sub && !issue.fields.issuetype.subtask) choices.push(sub);
  const standard = types.filter((t) => !t.subtask && (t.hierarchyLevel ?? 0) === 0);
  const task = standard.find((t) => /^task$/i.test(t.name)) || standard[0];
  if (task) choices.push(task);
  let failure;
  for (const type of choices) {
    const changeLines = changes
      .filter((d) => d.ref === input.componentRef)
      .map((d) => 'Change: ' + d.field + ' · ' + d.before + ' → ' + d.after);
    const lines = [
      input.description,
      ...(input.contextLines || [input.contextText || ('Board: ' + issue.key + ' · Component: ' + input.componentRef)]),
      ...changeLines,
    ];
    const fields = {
      project: { id: issue.fields.project.id },
      issuetype: { id: type.id },
      summary: input.summary,
      description: {
        type: 'doc',
        version: 1,
        content: [
          ...lines.map((text) => ({ type: 'paragraph', content: [{ type: 'text', text }] })),
          ...(input.contextUrl
            ? [{ type: 'paragraph', content: [{ type: 'text', text: 'View in GerberLens', marks: [{ type: 'link', attrs: { href: input.contextUrl } }] }] }]
            : []),
        ],
      },
    };
    if(input.assignee)fields.assignee={accountId:input.assignee};
    if(input.priority)fields.priority={id:input.priority};
    let update;
    if (type.subtask) fields.parent = { key: issue.key };
    else {
      await requirePermission(guard, issue.key, ['LINK_ISSUES']);
      const { issueLinkTypes } = await json(client, route`/rest/api/3/issueLinkType`);
      const link = issueLinkTypes.find((t) => /^relates$/i.test(t.name)) || issueLinkTypes[0];
      if (!link)
        throw Object.assign(Error('Enable a Jira issue link type to create a linked task.'), {
          definite: true,
        });
      update = { issuelinks: [{ add: { type: { name: link.name }, outwardIssue: { key: issue.key } } }] };
      if (issue.fields.security) fields.security = { id: issue.fields.security.id };
    }
    try {
      const properties = [{ key: 'gerberlens.operation', value: input.operation },...(input.association?[{key:'gerberlens.association',value:input.association}]:[])];
      markSubmitted();
      const result = await json(
        client,
        route`/rest/api/3/issue`,
        post({ fields, properties, ...(update ? { update } : {}) }),
      );
      return { key: result.key, type: type.name, parent: issue.key };
    } catch (error) {
      if (error.status !== 400 || !type.subtask || !task) throw error;
      failure = error;
    }
  }
  throw (
    failure ||
    Object.assign(Error('No creatable subtask or standard issue type is available in this project.'), {
      definite: true,
    })
  );
}
