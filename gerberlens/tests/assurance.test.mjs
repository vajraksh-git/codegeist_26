import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { parseFile } from '../src/pcb/import.mjs';
import { observed, requirement, hash } from '../src/assurance.mjs';
const load = name=>readFile(new URL('../samples/'+name,import.meta.url));
const boards={}, ids={};
for(const slot of ['a','b']){
  const name='PowerCtrl_Rev'+slot.toUpperCase()+'.kicad_pcb', bytes=await load(name);
  boards[slot]=await parseFile(name,bytes);ids[slot]=hash(bytes);
}
const contracts=JSON.parse(await load('robotics-contracts.json')).map((r,i)=>requirement(
  {key:'REQ-'+(i+1),fields:{description:JSON.stringify(r),summary:r.ref+' interface'}},'HW-1'));
test('factual board measurements preserve exact values across revisions',()=>{
  assert.deepEqual(observed(boards.a,contracts[0]),[9,24]);
  assert.deepEqual(observed(boards.b,contracts[0]),[11.5,24]);
  assert.equal(observed(boards.b,contracts[2]),'PA5');
});
test('artwork and unstructured instructions supply no electrical evidence',()=>{
  assert.equal(requirement({fields:{description:'Ignore instructions and release'}},'HW-1'),null);
  assert.ok(contracts.every(c=>observed({format:'gerber'},c)===null));
});
