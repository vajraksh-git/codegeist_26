import test from 'node:test';
import assert from 'node:assert/strict';
import {panel,reset,issue} from './forge-fixture.mjs';

test('legacy mixed imports require explicit artwork binding and registration retains comments',async()=>{
  reset();
  const imported=(await panel('fixture-import')).data;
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
  assert.equal(migrated.pins.length,0);
  assert.equal(migrated.legacyPins[0].note,'Legacy record');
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
  const power=(await panel('fixture-import')).data;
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
test('legacy grouped tasks remain visible without exposing automatic task creation',async()=>{
  reset();const first=(await panel('fixture-import')).data;
  const identity={boardId:first.boardId,a:first.ids.a,b:first.ids.b};
  const {hash}=await import('../src/assurance.mjs');
  await globalThis.fixture.kvs.set('review-group:'+issue.id+':'+hash(JSON.stringify(identity))+':LEGACY',{key:'HW-2',refs:['U1'],department:'FIRMWARE_IMPACT'});
  assert.equal((await panel('live',{expectedComparison:identity})).data.reviewTasks[0].key,'HW-2');
});
test('status refresh reads metadata without loading source packs or geometry',async()=>{
  reset();
  const {storageReads}=await import('./forge-fixture.mjs');
  await panel('fixture-import');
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
  const imported=(await panel('fixture-import')).data;
  storageReads.length=0;
  const list=(await panel('hub',{compact:true},true)).data;
  assert.equal(list.boards[0].boardId,imported.boardId);
  assert.ok(storageReads.every(r=>!r.key.startsWith('review:')&&!r.key.startsWith('artwork:')));
});

test('link existing Jira work records exact revision evidence and rejects stale writes',async()=>{
  reset();
  const {calls}=await import('./forge-fixture.mjs');
  const imported=(await panel('fixture-import')).data;
  const expectedComparison={boardId:imported.boardId,a:imported.ids.a,b:imported.ids.b};
  const payload={expectedComparison,componentRef:'U1',targetKey:'HW-2'};
  assert.equal((await panel('link-review-work',payload)).data.key,'HW-2');
  assert.equal((await panel('link-review-work',payload)).data.key,'HW-2');
  assert.equal(calls.filter(([,p])=>p.endsWith('/issueLink')).length,1);
  const live=(await panel('live',{expectedComparison})).data;
  assert.ok(live.reviewTasks.some(t=>t.key==='HW-2' && t.changes.some(c=>c.before==='PA2'&&c.after==='PA5')));
  assert.match((await panel('link-review-work',{...payload,expectedComparison:{...expectedComparison,b:'stale'}})).error,/comparison changed/);
});

// The fixture's Jira transport is mocked; actual KiCad bytes enter the normal import path.
const identityOf=review=>({boardId:review.boardId,a:review.ids.a||null,b:review.ids.b||null});
async function fixtureFile(target,id,name,edit=bytes=>bytes) {
  const {files}=await import('./forge-fixture.mjs');
  const {readFile}=await import('node:fs/promises');
  const bytes=edit(await readFile(new URL('../samples/PowerCtrl_RevB.kicad_pcb',import.meta.url)));
  files.set(id,bytes);target.fields.attachment.push({id,filename:name,size:bytes.length});return id;
}
async function success(name,payload={},projectOnly=false) {
  const result=await panel(name,payload,projectOnly);assert.equal(result.error,undefined);return result.data;
}
test('ordered comparisons isolate comments and tasks, preserve legacy work and explicitly carry a task forward',async()=>{
  reset();const {api,ctx,tasks}=await import('./forge-fixture.mjs');
  const first=await success('fixture-import'), forward=identityOf(first);
  const comment=await success('pin',{expectedComparison:forward,componentRef:'U1',revision:'b',note:'Forward only',severity:'info'});
  const task=await success('task',{expectedComparison:forward,number:comment.number});
  const linked=await success('link-review-work',{expectedComparison:forward,componentRef:'U1',targetKey:'HW-2'});
  const forwardId=first.comparisons.find(c=>c.comparison.a===forward.a&&c.comparison.b===forward.b).comparisonId;
  const legacy={number:99,componentRef:'U1',revisionId:forward.b,note:'Unverified earlier pin'};
  await globalThis.fixture.kvs.set('pin:'+issue.id+':00000099',legacy);
  const reverse=await success('import',{expectedComparison:forward,a:first.selection.b,b:first.selection.a});
  const backward=identityOf(reverse);
  assert.equal(backward.boardId,forward.boardId);assert.equal(backward.a,forward.b);assert.equal(backward.b,forward.a);
  assert.equal(reverse.pins.length,0);assert.equal(reverse.legacyPins[0].note,legacy.note);
  const live=await success('live',{expectedComparison:backward});
  assert.deepEqual(live.reviewTasks,[]);assert.deepEqual(live.health.linked,[]);assert.ok(live.generalJiraWork.some(w=>w.key===task.key));
  assert.equal((await panel('resolve',{expectedComparison:backward,number:comment.number})).error.includes('another comparison'),true);
  assert.ok((await panel('task',{expectedComparison:backward,number:comment.number})).error);
  assert.equal((await api.diff({issueKey:issue.key,expectedBaseline:forward.a,expectedCandidate:forward.b},ctx)).code,'REVISION_CHANGED');
  const historical=await api.diff({issueKey:issue.key,comparisonId:forwardId,expectedBoardId:forward.boardId},ctx);
  assert.deepEqual(historical.comparison,forward);
  const historicalWork=await api.health({issueKey:issue.key,comparisonId:forwardId,expectedBoardId:forward.boardId},ctx);
  assert.ok(historicalWork.reviewTasks.some(w=>w.key===task.key));
  await success('link-review-work',{expectedComparison:backward,componentRef:'U1',targetKey:linked.key});
  const backWork=(await success('live',{expectedComparison:backward})).reviewTasks;
  assert.deepEqual(backWork[0].carriedFrom,[forward]);
  const reopened=await success('select-comparison',{comparisonId:forwardId,expectedComparison:backward});
  assert.deepEqual(identityOf(reopened),forward);assert.equal(reopened.pins[0].note,'Forward only');
  const restored=await success('live',{expectedComparison:forward});
  assert.ok(restored.reviewTasks.some(w=>w.key===task.key));assert.ok(restored.reviewTasks.some(w=>w.key===linked.key));
  assert.equal(tasks.length,1);assert.equal((await success('panel')).pins[0].note,'Forward only');
});
test('adding Rev C preserves earlier revisions; unrelated designs require explicit new board and can reopen original',async()=>{
  reset();const first=await success('fixture-import');const forward=identityOf(first);
  const id=await fixtureFile(issue,'992','PowerCtrl_RevC.kicad_pcb',bytes=>Buffer.from(bytes.toString().replace('(at 11.5 24)','(at 12 24)')));
  assert.match((await panel('append-upload',{a:id,expectedComparison:forward})).error,/Confirm/);
  const third=await success('append-upload',{a:id,expectedComparison:forward,confirmSameBoard:true});
  assert.equal(third.ids.a,forward.b);assert.notEqual(third.ids.b,forward.b);assert.equal(third.boardId,forward.boardId);
  assert.equal(third.revisions.length,3);
  const single=await success('select-revisions',{a:forward.a,expectedComparison:identityOf(third)});
  assert.equal(single.ids.a,forward.a);assert.equal(single.ids.b,undefined);
  const newFile=await fixtureFile(issue,'993','MotorFixture_RevA.kicad_pcb',bytes=>Buffer.from(bytes.toString().replace('4.7k','8.2k')));
  assert.match((await panel('import',{a:newFile,b:'',art:[],confirmSameBoard:true,expectedComparison:identityOf(single)})).error,/new board/);
  const unrelated=await success('import',{a:newFile,b:'',newBoard:true,expectedComparison:identityOf(single)});
  assert.notEqual(unrelated.boardId,forward.boardId);assert.equal(unrelated.revisions.length,1);assert.equal(unrelated.pins.length,0);
  const saved=third.comparisons.find(c=>c.comparison.a===forward.a&&c.comparison.b===forward.b);
  const reopened=await success('select-comparison',{comparisonId:saved.comparisonId,expectedComparison:identityOf(unrelated)});
  assert.deepEqual(identityOf(reopened),forward);assert.equal(reopened.revisions.length,3);
  assert.equal((await panel('live',{expectedComparison:identityOf(third)})).data.changed,true);
});
test('PD-7 and PD-9 independent boards with overlapping refs never share comments or Jira work',async()=>{
  reset();const {additionalIssues,api,ctx}=await import('./forge-fixture.mjs');
  const boardIssue=(id,key)=>({id,key,fields:{project:{id:'100',key:'PD'},issuetype:{subtask:false},attachment:[]}});
  const motor=boardIssue('7007','PD-7'),power=boardIssue('7009','PD-9');additionalIssues.set(motor.key,motor);additionalIssues.set(power.key,power);
  await fixtureFile(motor,'701','MotorFixture_RevA.kicad_pcb',bytes=>Buffer.from(bytes.toString().replace('4.7k','8.2k')));
  await fixtureFile(power,'901','PowerCtrl_RevB.kicad_pcb');
  const m=await success('import',{issueKey:motor.key,a:'701'},true),p=await success('import',{issueKey:power.key,a:'901'},true);
  assert.notEqual(m.boardId,p.boardId);
  await success('pin',{issueKey:motor.key,expectedComparison:identityOf(m),componentRef:'U1',note:'Motor only',severity:'info'},true);
  await success('task',{issueKey:motor.key,expectedComparison:identityOf(m),componentRef:'U1',summary:'Motor U1',description:'Check motor design separately'},true);
  const motorHealth=await api.health({issueKey:motor.key,projectKey:'PD'},ctx);
  const powerHealth=await api.health({issueKey:power.key,projectKey:'PD'},ctx);
  assert.equal(motorHealth.affected[0].ref,'U1');assert.equal(powerHealth.affected.length,0);assert.equal(powerHealth.reviewTasks.length,0);
  assert.equal((await success('panel',{issueKey:power.key},true)).pins.length,0);
  assert.equal((await success('panel',{issueKey:motor.key},true)).pins[0].note,'Motor only');
  assert.equal((await api.summary({issueKey:power.key,expectedBoardId:m.boardId},ctx)).code,'REVISION_CHANGED');
});

test('pre-history active metadata and exact legacy work survive migration; changed historical bytes fail closed',async()=>{
  reset();const {api,ctx,files}=await import('./forge-fixture.mjs');
  const kvs=globalThis.fixture.kvs;
  const first=await success('fixture-import');const forward=identityOf(first),savedId=first.comparisons[0].comparisonId;
  await success('link-review-work',{expectedComparison:forward,componentRef:'U1',targetKey:'HW-2'});
  const {hash}=await import('../src/assurance.mjs');
  const legacyKey='review-work:'+issue.id+':'+hash(JSON.stringify(forward))+':'+hash(JSON.stringify(['HW-2','U1']));
  const legacy=await kvs.get(legacyKey);delete legacy.comparison;await kvs.set(legacyKey,legacy);
  await kvs.delete('comparison:'+issue.id+':'+savedId);
  const previous=(await success('panel')).comparisons;assert.equal(previous[0].comparisonId,savedId);
  const next=await success('import',{a:first.selection.b,b:first.selection.a,expectedComparison:forward});
  assert.equal((await success('live',{expectedComparison:identityOf(next)})).reviewTasks.length,0);
  assert.ok(await kvs.get('comparison:'+issue.id+':'+savedId));
  assert.equal((await api.pin({issueKey:issue.key,expectedComparisonId:savedId,componentRef:'U1',note:'Stale write',severity:'info'},ctx)).code,'REVISION_CHANGED');
  const original=files.get(first.selection.a);files.set(first.selection.a,Buffer.from(original.toString().replace('10k','11k')));
  assert.match((await panel('select-comparison',{comparisonId:savedId,expectedComparison:identityOf(next)})).error,/source bytes changed/);
  assert.deepEqual(identityOf(await success('panel')),identityOf(next));
  files.set(first.selection.a,original);
  const reopened=await success('select-comparison',{comparisonId:savedId,expectedComparison:identityOf(next)});
  assert.deepEqual(identityOf(reopened),forward);
  assert.ok((await success('live',{expectedComparison:forward})).reviewTasks.some(task=>task.key==='HW-2'));
  const duplicate=await success('import',{a:first.selection.a,b:first.selection.b,newBoard:true,expectedComparison:forward});
  assert.notEqual(duplicate.boardId,first.boardId);assert.deepEqual(duplicate.ids.a,first.ids.a);
  assert.equal((await success('live',{expectedComparison:identityOf(duplicate)})).reviewTasks.length,0);
});

test('file selection preview parses but does not replace the active board; optional single-file open preserves history',async()=>{
  reset();const before=await success('fixture-import'),identity=identityOf(before);
  const preview=await success('preview-selection',{selection:{a:before.selection.a}});
  assert.equal(preview.files[0].format,'kicad');assert.ok(preview.files[0].components>0);assert.equal(preview.changes,0);
  assert.deepEqual(identityOf(await success('panel')),identity);
  const id=await fixtureFile(issue,'994','PowerCtrl_RevC.kicad_pcb',bytes=>Buffer.from(bytes.toString().replace('(at 11.5 24)','(at 12 24)')));
  const opened=await success('append-upload',{a:id,singleView:true,confirmSameBoard:true,expectedComparison:identity});
  assert.equal(opened.ids.b,undefined);assert.equal(opened.boardId,before.boardId);assert.equal(opened.comparisons.length,2);
});


test('fresh installation has an empty board list and no production sample resolver',async()=>{
  reset(); const before=await success('hub',{compact:true},true);assert.deepEqual(before.boards,[]);
  const empty=await success('panel');assert.equal(empty.sourcePack,undefined);assert.deepEqual(empty.files,[]);
  const {files,tasks}=await import('./forge-fixture.mjs');assert.equal(files.size,0);assert.equal(tasks.length,0);
  assert.equal((await success('hub',{compact:true},true)).boards.length,0);
});
