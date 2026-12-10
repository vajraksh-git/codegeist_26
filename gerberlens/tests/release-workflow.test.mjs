import test from 'node:test';
import assert from 'node:assert/strict';
import { api, ctx, issue, visibleBug, tasks, panel, reset, configure } from './forge-fixture.mjs';
test('Jira-linked requirement through import, baseline evidence, Rovo read and IDE evidence submission', async()=>{
  reset();
  visibleBug.fields.description=JSON.stringify({schema:'gerberlens.contract.v1',board:issue.key,
    ref:'J1',type:'placement',expected:[9,24],tolerance:0.5,owner:'Mechanical'});
  const imported=await panel('sample');assert.ok(imported.data);
  const report=(await panel('release-context')).data;
  assert.equal(report.state,'Blocked');
  const contract=report.findings[0].contract;
  const verified=await panel('verify-interface',{contract:contract.id,version:contract.version,
    revision:report.baseline,reference:'Synthetic enclosure baseline record',confirmed:true});
  assert.equal(verified.data.findings[0].stale,true);
  const args={issueKey:issue.key,contract:contract.id,contractVersion:contract.version,
    revision:report.current,reference:'test-report.txt',observation:'Configuration only',confirmed:true};
  assert.equal((await api.submit(args,ctx)).status,'Pending human review');
  await api.submit(args,ctx);
  const next=await api.release({issueKey:issue.key},ctx);
  assert.equal(next.submissions.length,1);assert.equal(next.findings[0].stale,true);
  assert.equal(tasks.length,0);
  configure({allow:false});assert.ok((await api.submit(args,ctx)).error);
  assert.ok((await api.release({issueKey:issue.key},{})).error);
});
test('a Confluence contract is version-bound and fails closed when the source becomes private',async()=>{
  reset();await panel('sample');
  visibleBug.fields.description=JSON.stringify({schema:'gerberlens.spec-link.v1',board:issue.key,pageId:'71',ref:'J1',type:'placement'});
  const report=(await panel('release-context')).data;
  assert.equal(report.findings[0].contract.document.version,2);
  assert.equal(report.state,'Blocked');
  configure({canReadLibrary:false});
  assert.ok((await panel('release-context')).error);
});
test('a third revision gets a fresh assessment and importing the same source preserves registered metadata',async()=>{
  reset();
  const { files } = await import('./forge-fixture.mjs');
  const first=(await panel('sample')).data;
  const initial=(await panel('release-context')).data;
  const kvs=globalThis.fixture.kvs;
  const getRecord=id=>kvs.get('revision:'+issue.id+':'+id);
  const b=await getRecord(initial.current);
  await panel('import',first.selection);
  assert.deepEqual(await getRecord(initial.current),b);
  const bytes=Buffer.from(files.get(first.selection.b).toString().replace('(at 11.5 24)','(at 12 24)'));
  assert.notDeepEqual(bytes,files.get(first.selection.b));
  const id='10199';
  files.set(id,bytes);issue.fields.attachment.push({id,filename:'PowerCtrl_RevC.kicad_pcb',size:bytes.length});
  const result=await panel('import',{a:first.selection.b,b:id});
  assert.ok(result.data);
  const next=(await panel('release-context')).data;
  assert.equal(next.baseline,initial.current);assert.notEqual(next.current,initial.current);
  assert.equal((await getRecord(next.current)).parent,initial.current);
  assert.ok(next.changes.some(c=>c.ref==='J1'));
});
