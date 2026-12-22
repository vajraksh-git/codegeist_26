import test from 'node:test';
import assert from 'node:assert/strict';
import {zipSync} from 'fflate';
import {parseFile} from '../src/pcb/import.mjs';
const entry=value=>new TextEncoder().encode(value);
const matrix='LAYER {\nROW=1\nCONTEXT=BOARD\nTYPE=SIGNAL\nNAME=top\nPOLARITY=POSITIVE\n}\n';
test('ODB++ single-step ZIP plots standard positive/negative line and pad features in physical units',async()=>{
  const archive=zipSync({'job/matrix/matrix':entry(matrix),'job/steps/pcb/layers/top/features':entry('UNITS=MM\n$0 r600\n$1 rect1000x500\nL 5 5 35 15 0 P 0\nP 5 5 1 P 0 0\nP 5 5 0 N 0 0\n')});
  const model=await parseFile('job.zip',archive);
  assert.equal(model.sourceFormat,'odb++');
  assert.equal(model.layers[0].layer,'F.Cu');
  assert.equal(model.layers[0].commands.filter(c=>c.type==='pad').length,2);
  assert.equal(model.layers[0].commands.find(c=>c.type==='stroke').width,.6);
  assert.equal(model.layers[0].coordinatesVerified,true);
  assert.deepEqual(model.bounds,[4.5,-15.3,35.3,-4.7]);
});
test('ODB++ reports omitted unsupported records and rejects unsafe archive paths',async()=>{
  const archive=zipSync({'job/matrix/matrix':entry(matrix),'job/steps/pcb/layers/top/features':entry('UNITS=MM\n$0 r600\nL 0 0 10 10 0 P 0\nT unsupported\n$1 rect1000x500\nP 5 5 1 P 0 8 45\n')});
  const model=await parseFile('partial.zip',archive);
  assert.equal(model.layers[0].coordinatesVerified,false);
  assert.match(model.warnings.join(' '),/unsupported/);
  await assert.rejects(parseFile('unsafe.zip',zipSync({'../top.gbr':entry('x')})),/Unsafe archive/);
});
