import { confirmedWrite } from './forge-fixture.mjs';
import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { parseKiCad } from '../src/pcb/kicad.mjs';
import { parseFile } from '../src/pcb/import.mjs';
import { diffBoards } from '../src/pcb/review.mjs';
import { openReview } from '../src/pcb/open-review.mjs';
import { CHUNK_BYTES, DIRECT_LIMIT, uploadSelection, validateUpload } from '../src/pcb/uploads.mjs';
import { api, panel, files, issue, ctx, reset, tasks } from './forge-fixture.mjs';

const sample = (name) => readFile(new URL('../samples/' + name, import.meta.url));
const base = {
  issueKey: 'HW-1',
  projectKey: 'HW',
  componentRef: 'U1',
  severity: 'warning',
  note: 'Verify',
  summary: 'Verify',
  description: 'Verify pin map',
};
beforeEach(() => reset());
function attach(name, data) {
  const id = String(100 + files.size);
  files.set(id, Buffer.from(data));
  issue.fields.attachment.push({ id, filename: name, size: data.length });
  return id;
}
for (const [version, ref] of [
  ['20221018', '(fp_text reference "U1")'],
  ['20240108', '(property "Reference" "U1")'],
  ['20241229', '(property "Reference" "U1")'],
]) {
  test('KiCad ' + version + ' projects pad drills, via annuli and board/footprint edge arcs', () => {
    const pcb = parseKiCad(
      '(kicad_pcb (version ' +
        version +
        ') (footprint "Package" (at 20 10 90) ' +
        ref +
        ' (fp_arc (start 1 0)(mid 0 1)(end -1 0)(layer "Edge.Cuts")) (pad "1" smd rect (at 1 0)(size 1 2)(layers "F.Cu"))' +
        ' (pad "2" thru_hole oval (at 0 0)(size 3 2)(drill oval 2 1 (offset 0.2 0))(layers "*.Cu"))' +
        ' (pad "" np_thru_hole circle (at 0 2)(size 1 1)(drill 1)(layers "*.Cu")))' +
        ' (via (at 2 3)(size 0.8)(drill 0.4)(layers "F.Cu" "B.Cu")) (gr_arc (start 1 0)(mid 0 -1)(end -1 0)(layer "Edge.Cuts")))',
      'fixture',
    );
    const [c] = pcb.components;
    assert.deepEqual(
      c.pads.map((p) => p.padType),
      ['smd', 'thru_hole', 'np_thru_hole'],
    );
    assert.deepEqual(
      [c.pads[0].x, c.pads[0].y, c.pads[1].drill, c.pads[1].drillHeight, c.pads[1].drillOffset],
      [20, 9, 2, 1, [0.2, 0]],
    );
    const via = pcb.graphics.find((g) => g.layer === '*.Cu');
    assert.deepEqual([via.width, via.drill, via.points], [0.8, 0.4, [[2, 3]]]);
    assert.deepEqual(pcb.bounds, [-1, -1, 21, 11]);
  });
}
test('legacy module placement and semantic added, modified, moved and removed categories', async () => {
  assert.equal(
    parseKiCad('(kicad_pcb(module "lib" (at 1 2)(fp_text reference "J7")(fp_text value "USB")))', 'old')
      .components[0].ref,
    'J7',
  );
  const [a, b] = await Promise.all(
    ['A', 'B'].map(async (r) => parseFile('rev.kicad_pcb', await sample('PowerCtrl_Rev' + r + '.kicad_pcb'))),
  );
  assert.deepEqual(Object.fromEntries(diffBoards(a, b).map((d) => [d.ref, d.kind])), {
    C12: 'added',
    J1: 'moved',
    R14: 'modified',
    U1: 'modified',
  });
  assert.equal(diffBoards(b, a).find((d) => d.ref === 'C12').kind, 'removed');
});
test('upload guard checks exact byte boundary, rejects unsafe filenames and chooses the revision order', () => {
  validateUpload({ name: 'real.gbr', size: DIRECT_LIMIT });
  assert.throws(() => validateUpload({ name: 'real.gbr', size: DIRECT_LIMIT + 1 }), /Choose attachments/);
  assert.throws(() => validateUpload({ name: 'bad"\r\n.gbr', size: 10 }), /Choose a KiCad/);
  assert.deepEqual(
    uploadSelection([
      { id: '2', name: 'Test_RevB.kicad_pcb' },
      { id: '1', name: 'Test_RevA.kicad_pcb' },
      { id: '3', name: 'top.gtl' },
      { id: '4', name: 'holes.drl' },
    ]),
    { a: '1', b: '2', art: ['3', '4'] },
  );
});
test('multiple bounded bridge requests reassemble one exact Jira attachment, including retries', async () => {
  const content = Buffer.concat([
    await sample('PowerCtrl_RevA.kicad_pcb'),
    Buffer.alloc(CHUNK_BYTES * 3, 32),
  ]);
  const meta = {
    name: 'actual.kicad_pcb',
    size: content.length,
    hash: createHash('sha256').update(content).digest('hex'),
  };
  const before = await panel('finish-upload', meta);
  assert.match(before.error, /incomplete/);
  for (let i = 0; i < content.length; i += CHUNK_BYTES) {
    const chunk = {
      ...meta,
      index: i / CHUNK_BYTES,
      data: content.subarray(i, i + CHUNK_BYTES).toString('base64'),
    };
    assert.ok(JSON.stringify(chunk).length < 500000);
    assert.equal((await panel('stage-chunk', chunk)).data, true);
  }
  const completions = await Promise.all([panel('finish-upload', meta), panel('finish-upload', meta)]);
  const file = completions.find((r) => r.data)?.data;
  assert.ok(file);
  assert.deepEqual(files.get(file.id), content);
  assert.equal((await panel('finish-upload', meta)).data.id, file.id);
  assert.equal(issue.fields.attachment.length, 1);
  assert.equal(
    (await openReview((await panel('import', { a: file.id })).data)).boards.a.components.length,
    18,
  );
});
test('all five tools return structured results on an empty issue and never write a task', async () => {
  for (const tool of [api.summary, api.diff, api.health, api.pin, api.task])
    assert.equal((await tool(base, ctx)).code, 'NO_HARDWARE');
  assert.equal(tasks.length, 0);
});
test('single attached board supports summary and caller-visible health before and after import', async () => {
  const id = attach('control.kicad_pcb', await sample('PowerCtrl_RevB.kicad_pcb'));
  for (const imported of [false, true]) {
    if (imported) assert.ok((await panel('import', { b: id })).data);
    const s = await api.summary(base, ctx);
    assert.equal(s.componentCount, 19);
    assert.equal(s.bom.find((row) => row.refs.includes('R14')).value, '4.7k');
    const h = await api.health(base, ctx);
    assert.equal(h.affected.length,0);
    assert.equal(h.generalJiraWork[0].key,'HW-2');
    assert.equal(h.blockers,undefined);
    assert.equal((await api.diff(base, ctx)).code, 'TWO_REVISIONS_REQUIRED');
  }
  assert.equal((await confirmedWrite(api.pin, base, ctx)).componentRef, 'U1');
  assert.equal((await confirmedWrite(api.task, base, ctx)).parent, issue.key);
});
test('Gerber-only multi-file review includes solder mask and Excellon hits, and all tools handle missing components', async () => {
  const a = attach('fabrication.gts', await readFile(new URL('./fixtures/fabrication/mask.gbr', import.meta.url)));
  const b = attach(
    'drilled.drl',
    Buffer.from('M48\nMETRIC,TZ,000.000\nT01C0.800\n%\nT01\nX001000Y002000\nM30\n'),
  );
  const review = await openReview((await panel('import', { art: [a, b] })).data);
  assert.deepEqual(
    review.boards.art.layers.map((l) => l.layer),
    ['F.Mask', 'Drill'],
  );
  const summary = await api.summary(base, ctx);
  assert.equal(summary.componentCount, 0);
  assert.deepEqual(
    summary.layers.map((l) => l.layer),
    ['F.Mask', 'Drill'],
  );
  assert.equal((await api.health(base, ctx)).affected.length, 0);
  assert.equal((await api.diff(base, ctx)).code, 'TWO_REVISIONS_REQUIRED');
  for (const tool of [api.pin, api.task]) assert.equal((await tool(base, ctx)).code, 'NO_COMPONENTS');
});

test('read actions return exact comparison identity and focused component evidence, reject stale context', async () => {
  await panel('fixture-import');
  const diff = await api.diff(base, ctx);
  assert.ok(diff.comparison?.a && diff.comparison?.b);
  assert.ok(diff.invocationId);
  const request = {...base, expectedBaseline:diff.comparison.a, expectedCandidate:diff.comparison.b};
  const summary = await api.summary(request, ctx);
  assert.equal(summary.componentEvidence.componentRef, 'U1');
  assert.ok(summary.componentEvidence.baseline.pads.length);
  assert.ok(summary.componentEvidence.candidate.pads.length);
  assert.deepEqual(summary.componentEvidence.changes, diff.changes.filter(c=>c.ref==='U1'));
  assert.deepEqual((await api.health(request,ctx)).comparison,diff.comparison);
  for (const tool of [api.diff,api.summary,api.health])
    assert.equal((await tool({...request,expectedCandidate:'stale'},ctx)).code,'REVISION_CHANGED');
  assert.equal(tasks.length,0);
});
