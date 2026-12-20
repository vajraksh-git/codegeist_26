import test from 'node:test';
import assert from 'node:assert/strict';
import {panel,reset,issue} from './forge-fixture.mjs';

test('legacy mixed imports require explicit artwork binding and registration retains comments',async()=>{
  reset();
  const imported=(await panel('sample')).data;
  const kvs=globalThis.fixture.kvs;
  for(const prefix of ['review:','artwork:']){
    const key=prefix+issue.id, row=await kvs.get(key);
    delete row.ids;delete row.boardId;delete row.fabrication;
    await kvs.set(key,row);
  }
  await kvs.set('pin:'+issue.id+':00000001',{number:1,componentRef:'J1',note:'Legacy record'});
  const first=(await panel('register-revisions')).data;
  const again=(await panel('register-revisions')).data;
  assert.equal(first.current,again.current);
  const migrated=(await panel('panel')).data;
  assert.equal(migrated.fabrication,null);
  assert.equal(migrated.pins[0].note,'Legacy record');
  const bound=(await panel('import',{...imported.selection,artworkSlot:'a'})).data;
  assert.equal(bound.fabrication.revision,bound.ids.a);
  assert.notEqual(bound.fabrication.revision,bound.ids.b);
  assert.equal(bound.fabrication.boardId,bound.boardId);
  assert.equal(bound.fabrication.artifact,bound.ids.art);
});
test('independent home issues with matching revision labels retain independent source and board identities',async()=>{
  reset();
  const {saveReview}=await import('../src/storage.js');
  const {parseFile}=await import('../src/pcb/import.mjs');
  const {readFile}=await import('node:fs/promises');
  const power=(await panel('sample')).data;
  const bytes=await readFile(new URL('../samples/PowerCtrl_Profile.gko',import.meta.url));
  const name='TI_fixture_RevB.gko', definition=bytes.toString().replaceAll('X780000','X700000');
  const other={...issue,id:'2002',key:'HW-22'};
  await saveReview(other,{art:'901'},{art:await parseFile(name,Buffer.from(definition))},[],{art:{name,data:Buffer.from(definition).toString('base64')}});
  const saved=await globalThis.fixture.kvs.get('review:'+other.id);
  assert.notEqual(saved.boardId,power.boardId);
  assert.equal(saved.ids.b,undefined);
  assert.deepEqual(saved.selection,{art:'901'});
  const reload=(await panel('panel')).data;
  assert.equal(reload.boardId,power.boardId);
  assert.deepEqual(reload.selection,power.selection);
});
test('departmental tasks are revision-scoped, repeatable and stale requests fail',async()=>{
  reset();
  const imported=(await panel('sample')).data;
  const expectedComparison={boardId:imported.boardId,a:imported.ids.a,b:imported.ids.b};
  const input={expectedComparison,departments:['MECHANICAL_IMPACT','FIRMWARE_IMPACT']};
  const first=await panel('create-review-tasks',input);
  assert.equal(first.data.length,2);
  assert.deepEqual((await panel('create-review-tasks',input)).data,first.data);
  const stale=await panel('create-review-tasks',{...input,expectedComparison:{...expectedComparison,b:'stale'}});
  assert.match(stale.error,/comparison changed/);
});

test('status refresh reads metadata without loading source packs or geometry',async()=>{
  reset();
  const {storageReads}=await import('./forge-fixture.mjs');
  await panel('sample');
  const kvs=globalThis.fixture.kvs;
  const oldModel=await kvs.get('review:'+issue.id);
  const oldSource=await kvs.get('artwork:'+issue.id);
  const oldBytes=2*Buffer.byteLength(JSON.stringify(oldModel))+Buffer.byteLength(JSON.stringify(oldSource));
  storageReads.length=0;
  assert.ok((await panel('live')).data);
  assert.ok((await panel('pins')).data);
  assert.ok(storageReads.every(r=>!r.key.startsWith('review:')&&!r.key.startsWith('artwork:')));
  const newBytes=storageReads.reduce((sum,r)=>sum+r.bytes,0);
  console.log('Fixture heavy-path read estimate:',oldBytes,'bytes (old live + pins),',newBytes,'bytes (new live + pins)');
  assert.ok(newBytes<oldBytes);
});

test('compact list does not retrieve full source records and retains review identity',async()=>{
  reset();const {storageReads}=await import('./forge-fixture.mjs');
  const imported=(await panel('sample')).data;
  storageReads.length=0;
  const list=(await panel('hub',{compact:true},true)).data;
  assert.equal(list.boards[0].boardId,imported.boardId);
  assert.ok(storageReads.every(r=>!r.key.startsWith('review:')&&!r.key.startsWith('artwork:')));
});

test('link existing Jira work records exact revision evidence and rejects stale writes',async()=>{
  reset();
  const {calls}=await import('./forge-fixture.mjs');
  const imported=(await panel('sample')).data;
  const expectedComparison={boardId:imported.boardId,a:imported.ids.a,b:imported.ids.b};
  const payload={expectedComparison,componentRef:'U1',targetKey:'HW-2'};
  assert.equal((await panel('link-review-work',payload)).data.key,'HW-2');
  assert.equal((await panel('link-review-work',payload)).data.key,'HW-2');
  assert.equal(calls.filter(([,p])=>p.endsWith('/issueLink')).length,1);
  const live=(await panel('live',{expectedComparison})).data;
  assert.ok(live.reviewTasks.some(t=>t.key==='HW-2' && t.changes.some(c=>c.before==='PA2'&&c.after==='PA5')));
  assert.match((await panel('link-review-work',{...payload,expectedComparison:{...expectedComparison,b:'stale'}})).error,/comparison changed/);
});
