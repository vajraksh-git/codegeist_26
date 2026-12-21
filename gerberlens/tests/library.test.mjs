import { confirmedWrite } from './forge-fixture.mjs';
import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  panel,
  api,
  ctx,
  issue,
  files,
  libraryFiles,
  seedLibrary,
  reset,
  configure,
  calls,
} from './forge-fixture.mjs';
import { openReview } from '../src/pcb/open-review.mjs';
import { uploadHardware } from '../static/frontend/src/upload.js';
import { CHUNK_BYTES } from '../src/pcb/uploads.mjs';
import { fileLabel } from '../src/pcb/layers.mjs';

const input = {
  issueKey: 'HW-1',
  projectKey: 'HW',
  componentRef: 'U1',
  severity: 'warning',
  note: 'Verify net',
  summary: 'Check firmware',
  description: 'Verify mapping',
};
const selection = {
  pageId: '71',
  revAAttachmentId: 'att11',
  revBAttachmentId: 'att12',
  gerberAttachmentIds: ['att13'],
};
beforeEach(async () => {
  reset();
  await seedLibrary();
});
async function data(name, params, hub) {
  const response = await panel(name, params, hub);
  assert.equal(response.error, undefined);
  return response.data;
}
test('linked pages, title search, complete paginated file list, version-pinned import and all 5 actions', async () => {
  assert.deepEqual(
    (await data('listConfluenceHardwareSources', {})).pages.map((p) => p.id),
    ['71'],
  );
  assert.equal(
    (await data('listConfluenceHardwareSources', { searchQuery: 'Power' })).pages[0].title,
    'Power release',
  );
  assert.deepEqual((await data('listConfluenceHardwareSources', { searchQuery: 'absent' })).pages, []);
  assert.equal((await data('listConfluenceHardwareSources', { pageId: '71' })).files.length, 3);
  const opened = await openReview(await data('importFromConfluence', selection));
  assert.equal(files.size, 0);
  assert.equal(opened.library[0].pageTitle, 'Power release');
  assert.equal(opened.diff.length, 4);
  const summary = await api.summary(input, ctx);
  assert.equal(summary.componentCount, 19);
  assert.equal(summary.releaseFiles[0].version, 2);
  assert.equal(summary.releaseFiles[0].pageTitle, 'Power release');
  assert.equal((await api.diff(input, ctx)).changes.length, 1);
  assert.equal((await api.diff({...input,componentRef:undefined}, ctx)).changes.length, 4);
  assert.equal((await api.health(input, ctx)).affected.length,0);
  assert.equal((await api.health(input, ctx)).generalJiraWork[0].key,'HW-2');
  await data('link-review-work',{expectedComparison:{boardId:opened.boardId,a:opened.ids.a,b:opened.ids.b},componentRef:'U1',targetKey:'HW-2'});
  assert.equal((await api.health(input,ctx)).affected[0].ref,'U1');
  const detail = await api.health({...input,includeContext:true},ctx);
  assert.equal(detail.discussionContext.jira[0].comments[0].id,'123');
  assert.match(detail.discussionContext.jira[0].comments[0].text,/rationale not recorded/);
  assert.equal(detail.discussionContext.confluence[0].pageId,'71');
  assert.match(detail.discussionContext.confluence[0].text,/gerberlens.contract.v1/);
  assert.ok(calls.some(([actor,url])=>actor==='actor:actor-id'&&url.includes('/comment?')));
  assert.equal((await confirmedWrite(api.pin, input, ctx)).componentRef, 'U1');
  assert.ok((await confirmedWrite(api.task, input, ctx)).key);
  assert.equal((await data('hub', {}, true)).boards.length, 1);
  assert.ok(calls.some(([actor, url]) => actor === 'actor:actor-id' && url.includes('/wiki/api/v2/')));
  assert.ok(calls.some(([, url]) => url.endsWith('/download?version=2')));
  assert.match(
    (await panel('importFromConfluence', { ...selection, revAAttachmentId: 'att999' })).error,
    /selected Confluence page/,
  );
  assert.equal((await api.diff(input, ctx)).changes.length, 1);
  assert.equal((await api.diff({...input,componentRef:undefined}, ctx)).changes.length, 4);
});
test('revoked Confluence access closes cached panel, project index, pins and all MCP surfaces', async () => {
  await data('importFromConfluence', selection);
  configure({ canReadLibrary: false });
  assert.equal((await data('panel')).stale, true);
  assert.equal((await data('hub', {}, true)).boards.length, 0);
  assert.ok((await panel('pins')).error);
  for (const tool of [api.summary, api.diff, api.health, api.pin, api.task])
    assert.equal((await tool(input, ctx)).code, 'SOURCE_UNAVAILABLE');
});
test('incrementally stacks separate mixed-source fabrication layers while preserving both revisions', async () => {
  const original = await data('importFromConfluence', selection);
  for (const [id, name] of [
    ['901', 'Power.GBL'],
    ['902', 'Power.G1'],
    ['903', 'Power.GTL'],
    ['904', 'Power.G2'],
  ]) {
    assert.ok(fileLabel(name));
    // A filename-only RS-274X export must not carry a contradictory X2 profile attribute.
    const bytes = Buffer.from(libraryFiles.get('att13').bytes.toString().replace(/%TF\.FileFunction,[^*]+\*%/i, ''));
    files.set(id, bytes);
    issue.fields.attachment.push({ id, filename: name, size: bytes.length });
    await data('append-upload', { art: id });
  }
  const result = await openReview(await data('append-upload', { art: '903' }));
  assert.equal(result.selection.a, original.selection.a);
  assert.equal(result.selection.b, original.selection.b);
  assert.match(
    (await panel('import', { expectedSelection: original.selection, art: [] })).error,
    /review changed/,
  );
  assert.equal(result.diff.length, 4);
  assert.deepEqual(
    result.boards.art.layers.map((l) => l.layer),
    ['Edge.Cuts', 'B.Cu', 'In1.Cu', 'F.Cu', 'In2.Cu'],
  );
  const changed = await data('importFromConfluence', { pageId: '71', gerberAttachmentIds: [] });
  assert.equal(changed.selection.art.length, 4);
  assert.equal(changed.selection.b, original.selection.b);
  await data('clear-review');
  assert.equal((await data('hub', {}, true)).boards.length, 0);
  assert.equal((await api.summary(input, ctx)).code, 'IMPORT_REQUIRED');
  assert.equal(files.size, 4);
  assert.equal(libraryFiles.size, 3);
});
test('four bounded invoke workers finish out of order and recreate exact bytes in Jira', async () => {
  const src = await readFile(new URL('../samples/PowerCtrl_RevA.kicad_pcb', import.meta.url));
  const bytes = Buffer.concat([src, Buffer.alloc(CHUNK_BYTES * 9, 32)]);
  const file = new File([bytes], 'Production.kicad_pcb');
  const order = [];
  let active = 0,
    peak = 0;
  const call = async (name, input) => {
    if (name === 'stage-chunk') {
      active++;
      peak = Math.max(peak, active);
      assert.ok(Buffer.byteLength(JSON.stringify(input)) < 500000);
      await new Promise((r) => setTimeout(r, input.index === 0 ? 60 : 3));
      const res = await data(name, input);
      order.push(input.index);
      active--;
      return res;
    }
    if (name === 'finish-upload') assert.equal(active, 0);
    return data(name, input);
  };
  const review = await openReview(await uploadHardware([file], call, () => {}));
  assert.equal(peak, 4);
  assert.notEqual(order[0], 0);
  assert.deepEqual(files.get(review.selection.a), bytes);
  assert.equal(review.boards.a.components.length, 18);
});
