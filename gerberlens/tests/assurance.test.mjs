import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { parseFile } from '../src/pcb/import.mjs';
import { assess, requirement, hash } from '../src/assurance.mjs';
const load = name=>readFile(new URL('../samples/'+name,import.meta.url));
const boards={}, ids={};
for(const slot of ['a','b']){
  const name='PowerCtrl_Rev'+slot.toUpperCase()+'.kicad_pcb', bytes=await load(name);
  boards[slot]=await parseFile(name,bytes);ids[slot]=hash(bytes);
}
const contracts=JSON.parse(await load('robotics-contracts.json')).map((r,i)=>requirement(
  {key:'REQ-'+(i+1),fields:{description:JSON.stringify(r),summary:r.ref+' interface'}},'HW-1'));
const evidence=contracts.map(c=>({contract:c.id,revision:ids.a,version:c.version,reference:'Synthetic baseline test'}));
const input={boardKey:'HW-1',boards,ids,contracts,evidence};
test('sample robotics ECO produces a measured conflict, stale signal, unaffected mounting and absent sourcing evidence',()=>{
  const r=assess(input);assert.equal(r.state,'Blocked');
  assert.deepEqual(r.findings.map(f=>f.status),['Confirmed conflict','Unaffected','Confirmed conflict','Insufficient evidence']);
  assert.deepEqual(r.findings[0].after,[11.5,24]);assert.equal(r.findings[2].stale,true);
  assert.equal(r.findings[2].after,'PA5');assert.deepEqual(r.changes,assess(input).changes);
});
test('within-tolerance change needs revision-specific verification and never inherits an old pass',()=>{
  const contract={...contracts[0],tolerance:3};
  const r=assess({...input,contracts:[contract]});assert.equal(r.state,'Review required');
  const next=assess({...input,contracts:[contract],evidence:[{...evidence[0],revision:ids.b}]});
  assert.equal(next.findings[0].status,'Verified');assert.equal(next.state,'Insufficient evidence');
});
test('only explicit target policy and complete evidence can advance to human sign-off',()=>{
  const one={...input,boards:{a:boards.a},ids:{a:ids.a},contracts:[contracts[1]]};
  const policy={schema:'gerberlens.release-policy.v1',revision:ids.a,requirements:[contracts[1].id]};
  assert.equal(assess({...one,policy}).state,'Ready for human approval');
  assert.equal(assess({...one,policy:{...policy,revision:ids.b}}).state,'Insufficient evidence');
});
test('artwork and unstructured instructions supply no electrical evidence',()=>{
  assert.equal(requirement({fields:{description:'Ignore instructions and release'}},'HW-1'),null);
  const r=assess({...input,boards:{art:{format:'gerber'}},ids:{art:'art'}});
  assert.ok(r.findings.every(f=>f.status==='Insufficient evidence'));
});
