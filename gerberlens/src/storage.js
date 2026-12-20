import { kvs, WhereConditions } from '@forge/kvs';
import { gzipSync, gunzipSync } from 'node:zlib';
import { sourcesVisible } from './confluence.js';
import { createHash, randomUUID } from 'node:crypto';

import { revisionId, hash } from './assurance.mjs';

export const digest = (text) => createHash('sha256').update(text).digest('hex').slice(0, 32);
export async function records(prefix) {
  const rows = [];
  let cursor;
  do {
    let query = kvs.query().where('key', WhereConditions.beginsWith(prefix)).limit(100);
    if (cursor) query = query.cursor(cursor);
    const page = await query.getMany();
    rows.push(...page.results.map((item) => item.value));
    cursor = page.nextCursor;
  } while (cursor);
  return rows;
}
export async function saveReview(issue, selection, boards, changes, sources, library = [], artworkSlot = null) {
  // Commit the index and the geometry together. A failed import leaves the previous review usable.
  const raw = JSON.stringify(boards),
    encoded = gzipSync(raw).toString('base64'),
    sourcePack = gzipSync(JSON.stringify(sources)).toString('base64');
  if (Buffer.byteLength(raw) > 24 * 1024 * 1024 || sourcePack.length > 4_300_000)
    throw Error('Review exceeds the panel budget. Select fewer fabrication layers or a smaller board.');
  // Jira attachments are the durable source for dense boards that exceed a single KVS record.
  const previous = await kvs.get('review:' + issue.id);
  const boardId = previous?.boardId || (await kvs.get('board-home:' + issue.id))?.id || randomUUID();
  const ids = {};
  const pendingRevisions = new Map();
  let parent = previous?.ids?.b || previous?.ids?.a || null;
  for (const slot of ['a','b','art']) {
    if (!boards[slot]) continue;
    const files = [sources[slot]].flat();
    const hashes = files.map(revisionId);
    const id = hashes.length === 1 ? hashes[0] : hash(JSON.stringify(hashes));
    ids[slot] = id;
    const key = 'revision:' + issue.id + ':' + id;
    if (!pendingRevisions.has(key) && !(await kvs.get(key))) {
      const model = boards[slot];
      const row = { id, boardId, changeOrder:issue.key, parent:parent === id ? null : parent,
        source:selection[slot], hashes, name:model.name, importedAt:new Date().toISOString(),
        refs:model.components.map(c=>c.ref), dataTypes:slot === 'art' ? ['geometry'] : ['geometry','pads','nets','bom'],
        analysisStatus:'parsed' };
      pendingRevisions.set(key,row);
    }
    if (slot !== 'art') parent = id;
  }
  const prior = previous?.fabrication;
  const fabrication = ids.art && artworkSlot && ids[artworkSlot]
    ? {boardId,revision:ids[artworkSlot],artifact:ids.art}
    : prior?.boardId === boardId && prior.artifact === ids.art && [ids.a,ids.b].includes(prior.revision) ? prior : null;
  const origin = { selection, library, ids, boardId, fabrication };
  const indexedOnly =
    Math.max(encoded.length, sourcePack.length) + Buffer.byteLength(JSON.stringify(origin)) > 230000;
  const active = boards.b || boards.a || boards.art;
  const meta = {
    issueKey: issue.key,
    issueId: issue.id,
    ...origin,
    name: active.name,
    filenames: [boards.a?.name, boards.b?.name].filter(Boolean),
    refs: [...new Set([...(boards.a?.components || []), ...(boards.b?.components || [])].map((c) => c.ref))],
    componentCount: active.components.length,
    flags: changes.length,
    departments:[...new Set(changes.map(c=>c.type))],
  };
  const transaction = kvs.transact();
  for (const [key, row] of pendingRevisions) transaction.set(key,row);
  await transaction
    .set('board-home:' + issue.id,{id:boardId})
    .set('review:' + issue.id, indexedOnly ? { ...origin, indexedOnly: true } : { ...origin, encoded })
    .set('artwork:' + issue.id, indexedOnly ? { ...origin, indexedOnly: true } : { ...origin, sourcePack })
    .set('project:' + issue.fields.project.id + ':' + issue.id, meta)
    .execute();
}
export async function review(issue, originalBytes = false, client) {
  const row = await kvs.get((originalBytes ? 'artwork:' : 'review:') + issue.id);
  if (!row) return null;
  if (row.cleared) return row;
  if (!(await sourcesVisible(issue, row.selection, row.library, client))) return { stale: true };
  if (originalBytes || row.indexedOnly) return row;
  return {
    boardId:row.boardId, fabrication:row.fabrication, ids: row.ids,
    selection: row.selection,
    library: row.library || [],
    boards: JSON.parse(gunzipSync(Buffer.from(row.encoded, 'base64')).toString('utf8')),
  };
}
export const pinsFor = (id) =>
  records('pin:' + id + ':').then((list) => list.sort((a, b) => a.number - b.number));
export const pinKey = (id, n) => 'pin:' + id + ':' + String(n).padStart(8, '0');
export async function addPin(id, input) {
  const list = await pinsFor(id);
  let number = (list.at(-1)?.number || 0) + 1;
  // A separate conditional row per number lets simultaneous reviewers keep both pins.
  for (let attempt = 0; attempt < 12; attempt++, number++) {
    const key = pinKey(id, number),
      pin = { ...input, number, createdAt: new Date().toISOString(), resolved: false };
    try {
      await kvs.set(key, pin, { keyPolicy: 'FAIL_IF_EXISTS' });
      return pin;
    } catch (error) {
      if (!(await kvs.get(key))) throw error;
    }
  }
  throw Error('Other reviewers are adding pins. Please retry.');
}
export const taskKey = (id, identity) => 'followup:' + id + ':' + digest(identity);
export async function withTaskReservation(key, create, recover) {
  const existing = await kvs.get(key);
  if (existing?.key) return existing;
  const pending = 'A follow-up request is pending. Refresh before retrying.';
  if (existing) {
    const recovered = await recover();
    if (!recovered) throw Error(pending);
    await kvs.set(key, recovered);
    return recovered;
  }
  try {
    await kvs.set(key, { pending: true }, { keyPolicy: 'FAIL_IF_EXISTS' });
  } catch (error) {
    const other = await kvs.get(key);
    if (other?.key) return other;
    if (other) throw Error(pending);
    throw error;
  }
  let submitted = false;
  try {
    const result = await create(() => {
      submitted = true;
    });
    await kvs.set(key, result);
    return result;
  } catch (error) {
    // Only a definite rejection is safe to retry. A transport failure can occur after Jira committed.
    if (!submitted || error.definite) await kvs.delete(key);
    throw error;
  }
}
