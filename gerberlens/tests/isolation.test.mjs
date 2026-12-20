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
