import { route } from '@forge/api';
import { supported, MAX_FILE } from './pcb/import.mjs';
import { confluencePagePath, websiteOrigin } from './navigation.mjs';
import { installationSites } from './site.js';

const pageIdPattern = /^\d+$/;
const attachmentIdPattern = /^(?:att)?\d+$/;
export const confluenceRef = (pageId, id, version) => ['cf', pageId, id, version].join(':');
export const selectionIds = (selection) =>
  Object.values(selection || {})
    .flat()
    .filter(Boolean);

async function confluenceJson(client, path) {
  const res = await client.requestConfluence(path);
  if (!res.ok)
    throw Object.assign(Error('Confluence could not open this source (' + res.status + ').'), {
      status: res.status,
    });
  return res.json();
}
async function getPage(client, id) {
  if (!pageIdPattern.test(id)) throw Error('Choose a valid Confluence page.');
  const page = await confluenceJson(client, route`/wiki/api/v2/pages/${id}`);
  return { id: String(page.id), title: page.title, url: confluencePagePath(id) };
}
export async function pageHardware(client, id) {
  const page = await getPage(client, id),
    files = [];
  let cursor;
  do {
    const path = cursor
      ? route`/wiki/api/v2/pages/${id}/attachments?limit=100&cursor=${cursor}`
      : route`/wiki/api/v2/pages/${id}/attachments?limit=100`;
    const list = await confluenceJson(client, path);
    for (const f of list.results) {
      if (!supported(f.title) || !attachmentIdPattern.test(f.id) || !Number.isInteger(f.version?.number))
        continue;
      files.push({
        id: confluenceRef(id, f.id, f.version.number),
        attachmentId: String(f.id),
        pageId: page.id,
        pageTitle: page.title,
        pageUrl: page.url,
        version: f.version.number,
        name: f.title,
        size: f.fileSize,
      });
    }
    cursor =
      list._links?.next && new URL(list._links.next, 'https://api.atlassian.com').searchParams.get('cursor');
  } while (cursor);
  return { page, files };
}
function linkedPage(link, sites) {
  try {
    const url = new URL(link.object?.url);
    if (url.protocol !== 'https:' || url.username || url.password || !sites.has(url.origin)) return null;
    const wiki = url.pathname.startsWith('/wiki/') || /confluence/i.test(link.application?.typeName || '');
    if (!wiki) return null;
    const id =
      url.searchParams.get('pageId') ||
      url.pathname.match(/\/pages\/(\d+)(?:\/|$)/)?.[1] ||
      new URLSearchParams(link.globalId).get('pageId');
    return pageIdPattern.test(id) ? id : null;
  } catch {
    return null;
  }
}
export async function listSources(issue, client, { searchQuery = '', pageId, searchCursor }, context = {}, knownSites) {
  if (pageId) return pageHardware(client, String(pageId));
  const query = String(searchQuery).trim().slice(0, 160);
  if (query) {
    const literal = query.replaceAll('\\', '\\\\').replaceAll('"', '\\"');
    const cql = 'type = page AND title ~ "' + literal + '"';
    const path = searchCursor
      ? route`/wiki/rest/api/search?cql=${cql}&limit=50&cursor=${searchCursor}`
      : route`/wiki/rest/api/search?cql=${cql}&limit=50`;
    const result = await confluenceJson(client, path);
    const nextCursor = result._links?.next
      ? new URL(result._links.next, 'https://api.atlassian.com').searchParams.get('cursor')
      : null;
    return {
      nextCursor,
      pages: result.results
        .filter((r) => r.content?.type === 'page')
        .map((r) => ({ id: String(r.content.id), title: r.content.title })),
    };
  }
  const res = await client.requestJira(route`/rest/api/3/issue/${issue.key}/remotelink`);
  if (!res.ok) throw Error('Could not read Jira page links (' + res.status + '). Search by page title.');
  const links = await res.json();
  if (!links.length) return { pages: [] };
  const sites = knownSites || await installationSites(client, context, true);
  const allowed = new Set([sites.jira, sites.confluence, sites.canonical, websiteOrigin(context.siteUrl)].filter(Boolean));
  if (!allowed.size) throw Error('Could not resolve the Jira site for linked pages. Search by page title.');
  const ids = [...new Set(links.map((link) => linkedPage(link, allowed)).filter(Boolean))];
  const pages = await Promise.all(
    ids.map(async (id) => {
      try {
        return await getPage(client, id);
      } catch (e) {
        if ([403, 404].includes(e.status)) return null;
        throw e;
      }
    }),
  );
  return { pages: pages.filter(Boolean) };
}
// A review may combine Jira and several Confluence pages. Recheck the caller's access
// to each selected file before returning any cached geometry, pins or project counts.
export async function sourcesVisible(issue, selection, library, client, pageReads = new Map()) {
  const allowed = new Set((issue.fields.attachment || []).map((f) => String(f.id)));
  const selected = selectionIds(selection);
  const byPage = Map.groupBy(
    (library || []).filter((f) => selected.includes(f.id)),
    (f) => f.pageId,
  );
  for (const [pageId, files] of byPage) {
    let current;
    try {
      if(!pageReads.has(pageId))pageReads.set(pageId,pageHardware(client,pageId));
      current = await pageReads.get(pageId);
    } catch (e) {
      if ([401, 403, 404].includes(e.status)) return false;
      throw e;
    }
    for (const file of files) {
      if (current.files.some((f) => f.attachmentId === file.attachmentId && f.version >= file.version))
        allowed.add(file.id);
    }
  }
  return selected.every((id) => allowed.has(id));
}
export async function readLibraryFile(client, file) {
  if (file.size > MAX_FILE) throw Error(file.name + ' exceeds the 12 MiB import limit.');
  const res = await client.requestConfluence(
    route`/wiki/rest/api/content/${file.pageId}/child/attachment/${file.attachmentId}/download?version=${file.version}`,
    { redirect: 'follow' },
  );
  if (!res.ok) throw Error('Could not download ' + file.name + ' from Confluence (' + res.status + ').');
  const bytes = Buffer.from(await res.arrayBuffer());
  if (bytes.length !== file.size)
    throw Error('Confluence returned an incomplete attachment. Refresh the release and try again.');
  return bytes;
}

// A Jira requirement explicitly identifies the spec page. Only a structured code block is a proposal.
export async function specContracts(client, pageId) {
  if (!pageIdPattern.test(pageId)) throw Error('Invalid specification page ID.');
  const page = await confluenceJson(client, route`/wiki/api/v2/pages/${pageId}?body-format=atlas_doc_format`);
  const document = JSON.parse(page.body?.atlas_doc_format?.value || '{}');
  const blocks = [];
  function collect(node) {
    if (node.type === 'codeBlock') {
      try {
        const value = JSON.parse((node.content || []).map(item=>item.text || '').join(''));
        if (value?.schema === 'gerberlens.contract.v1') blocks.push(value);
      } catch { /* Other code samples have no bearing on engineering requirements. */ }
    } else for (const child of node.content || []) collect(child);
  }
  collect(document);
  return {blocks,pageId,title:page.title,version:page.version?.number};
}
