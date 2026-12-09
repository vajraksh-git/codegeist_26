import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { zipSync, strToU8 } from 'fflate';
import { parseFile, MAX_FILE } from '../src/pcb/import.mjs';
import { parseKiCad } from '../src/pcb/kicad.mjs';
import { diffBoards, mapHealth, boardSummary } from '../src/pcb/review.mjs';

const sample = (name) => readFile(new URL('../samples/' + name, import.meta.url));
const load = async (rev) => {
  const n = 'PowerCtrl_Rev' + rev + '.kicad_pcb';
  return parseFile(n, await sample(n));
};
const [a, b] = await Promise.all([load('A'), load('B')]);
test('real sample geometry, BOM and every cross-team change', () => {
  assert.deepEqual(a.bounds, [0, 0, 78, 48]);
  assert.deepEqual([a.components.length, b.components.length], [18, 19]);
  assert.ok(a.graphics.some((g) => g.layer === 'B.Cu'));
  assert.equal(
    boardSummary(a, []).bom.reduce((n, row) => n + row.quantity, 0),
    18,
  );
  assert.deepEqual(
    diffBoards(a, b).map((d) => [d.type, d.ref, d.field, d.before, d.after]),
    [
      ['PROCUREMENT_IMPACT', 'C12', 'Component', 'Absent', '1uF'],
      ['MECHANICAL_IMPACT', 'J1', 'Position · 2.5 mm', '9, 24', '11.5, 24'],
      ['PROCUREMENT_IMPACT', 'R14', 'value', '10k', '4.7k'],
      ['FIRMWARE_IMPACT', 'U1', 'Pin 14', 'PA2', 'PA5'],
    ],
  );
  assert.deepEqual(diffBoards(a, a), []);
  assert.equal(diffBoards(b, a).find((x) => x.ref === 'C12').after, 'Absent');
});
test('KiCad properties, escaped strings, rotated pads and pad net IDs', () => {
  const board = parseKiCad(
    '(kicad_pcb (net 3 "a(b)") (footprint "fp" (at 10 20 90) (property "Reference" "U3") (property "Value" "a\\"b") (pad "1" smd rect (at 2 0 90) (size 1 2) (layers "F.Cu") (net 3))))',
    'modern',
  );
  const c = board.components[0];
  assert.deepEqual([c.value, c.pads[0].x, c.pads[0].y, c.pads[0].net], ['a"b', 10, 18, 'a(b)']);
  assert.throws(() => parseKiCad('(kicad_pcb (', 'broken'), /complete/);
  assert.throws(() => parseKiCad('(foo)', 'bad'), /kicad_pcb/);
});
test('edge geometry is order independent and detects internal cutouts without a bounds change', () => {
  const clone = structuredClone(a);
  clone.graphics.reverse().forEach((g) => g.points.reverse());
  assert.deepEqual(diffBoards(a, clone), []);
  clone.graphics.push({
    layer: 'Edge.Cuts',
    points: [
      [5, 5],
      [7, 5],
    ],
  });
  assert.equal(diffBoards(a, clone)[0].ref, 'BOARD');
});
test('pad order does not generate firmware noise and pin removal does', () => {
  const c = structuredClone(a),
    u = c.components.find((x) => x.ref === 'U1');
  u.pads.reverse();
  assert.deepEqual(diffBoards(a, c), []);
  u.pads.pop();
  assert.equal(diffBoards(a, c)[0].after, 'Absent');
});
test('Gerber strokes, inches, modal coordinates, flashes, region, ZIP filtering and errors', async () => {
  const source = await sample('PowerCtrl_Profile.gko');
  const outline = await parseFile('outline.gko', source);
  assert.equal(outline.layers[0].layer, 'Edge.Cuts');
  assert.equal(outline.layers[0].commands.find((c) => c.type === 'stroke').path.length, 8);
  const inch = strToU8(
    '%FSLAX24Y24*%%MOIN*%%ADD10C,0.010*%D10*X10000Y10000D03*G01*X0Y0D02*G36*X10000D01*Y10000D01*X0Y0D01*G37*M02*',
  );
  const set = await parseFile(
    'fab.zip',
    zipSync({ 'top.gtl': inch, 'nested/bottom.gbl': inch, 'readme.txt': strToU8('unused') }),
  );
  assert.deepEqual(
    set.layers.map((l) => l.layer),
    ['F.Cu', 'B.Cu'],
  );
  assert.equal(set.layers[0].scale, 25.4);
  assert.ok(set.layers[0].commands.some((c) => c.type === 'fill'));
  assert.ok(set.layers[0].commands.some((c) => c.type === 'pad'));
  await assert.rejects(parseFile('empty.zip', zipSync({ 'readme.txt': inch })), /No supported/);
  await assert.rejects(parseFile('bad.gbr', strToU8('oops')), /RS-274X/);
  await assert.rejects(parseFile('big.gbr', Buffer.alloc(MAX_FILE + 1)), /limit/);
});
test('health uses whole designators, Jira rich text, category precedence and unique blocker counts', () => {
  const issue = (key, summary, category, type, description) => ({
    key,
    fields: {
      summary,
      description,
      status: { statusCategory: { key: category }, name: category },
      issuetype: { name: type },
    },
  });
  const rich = {
    type: 'doc',
    content: [
      {
        type: 'paragraph',
        content: [
          { type: 'text', text: 'Inspect r' },
          { type: 'text', text: '14' },
        ],
      },
    ],
  };
  const health = mapHealth(b.components, [
    issue('HW-1', 'U10 GPIO', 'new', 'Bug'),
    issue('HW-2', 'U1 and J1', 'new', 'Bug', rich),
    issue('HW-3', 'U1', 'done', 'Bug'),
    issue('HW-4', 'J2', 'indeterminate', 'Task'),
  ]);
  assert.equal(health.blockers, 1);
  assert.deepEqual(health.byRef.U1, { state: 'blocker', keys: ['HW-2', 'HW-3'] });
  assert.equal(health.byRef.R14.state, 'blocker');
  assert.equal(health.byRef.J2.state, 'active');
});
