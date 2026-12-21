import test from 'node:test';
import assert from 'node:assert/strict';
import { api, calls, configure, confirmedWrite, ctx, issue, panel, reset, seedLibrary, seedLinkedIssue, tasks } from './forge-fixture.mjs';
import { openReview } from '../src/pcb/open-review.mjs';
import { websiteOrigin } from '../src/navigation.mjs';
const { installationSites } = await import('../src/site.js');

const source = {pageId:'71', revAAttachmentId:'att11', revBAttachmentId:'att12'};

test('website metadata accepts actual custom product domains and rejects the REST gateway',async()=>{
  let reads=0;
  const client={requestJira:async()=>{reads++;return Response.json({
    baseUrl:'https://tenant.invalid',displayUrl:'https://jira.custom.invalid',
    displayUrlConfluence:'https://wiki.custom.invalid/wiki',
  });}};
  const sites=await installationSites(client,{siteUrl:'https://api.atlassian.com'},true);
  assert.deepEqual(sites,{jira:'https://jira.custom.invalid',canonical:'https://tenant.invalid',confluence:'https://wiki.custom.invalid'});
  assert.equal((await installationSites(client,{siteUrl:'https://tenant.invalid'})).jira,'https://tenant.invalid');
  assert.equal(reads,1);
  const missing=await installationSites({requestJira:async()=>Response.json({baseUrl:'https://api.atlassian.com'})});
  assert.equal(missing.jira,null);
  assert.equal(missing.confluence,null);
});

test('a newly linked issue remains unregistered until import and the native action then reads the current Confluence board',async()=>{
  reset(); await seedLibrary();
  const second=seedLinkedIssue();
  const native={context:{jira:{issueKey:22,issueId:Number(second.id)}}};
  const pending=await api.summary(native,ctx);
  assert.equal(pending.issueKey,second.key);
  assert.equal(pending.code,'NO_HARDWARE');
  assert.match(pending.error,/Import PCB.*Confluence/);
  const linked=await panel('listConfluenceHardwareSources',{},false,second.key);
  assert.deepEqual(linked.data.pages.map(page=>page.id),['71']);
  assert.equal((await panel('issue-card',{},false,second.key)).data.registered,undefined);
  const imported=await panel('importFromConfluence',source,false,second.key,second.key);
  assert.equal(imported.error,undefined);
  assert.ok((await panel('issue-card',{},false,second.key)).data.registered);
  assert.equal((await openReview(imported.data)).diff.length,4);
  assert.deepEqual(second.fields.attachment,[]);
  calls.length=0;
  const [board,mcp,diff]=await Promise.all([api.summary(native,ctx),api.summary({issueKey:second.key,comparisonId:imported.data.activeComparisonId},ctx),api.diff(native,ctx)]);
  assert.equal(board.registered,true);
  assert.deepEqual(board.comparison,mcp.comparison);
  assert.equal(mcp.revisionFiles.candidate,'PowerCtrl_RevB.kicad_pcb');
  assert.equal(diff.changes.find(c=>c.ref==='U1').after,'PA5');
  assert.ok(calls.some(([actor,url])=>actor==='actor:actor-id'&&url.includes('/download?version=2')));
  assert.ok(!calls.some(([,url])=>url.includes('/attachment/content/')));
  configure({canReadLibrary:false});
  assert.equal((await api.summary(native,ctx)).code,'SOURCE_UNAVAILABLE');
  assert.doesNotMatch(JSON.stringify(await api.summary(native,ctx)),/PowerCtrl/);
});

test('UI and MCP task links use website addresses, and project and issue boards keep separate activity',async()=>{
  reset(); await seedLibrary();
  const second=seedLinkedIssue();
  assert.ok((await panel('fixture-import')).data);
  const projectImport=await panel('importFromConfluence',{...source,issueKey:second.key},true);
  assert.equal(projectImport.error,undefined);
  const one=await panel('task',{componentRef:'U1',summary:'First board task',description:'Compare pin 14'});
  const two=await confirmedWrite(api.task,{issueKey:second.key,componentRef:'U1',summary:'Second board task',description:'Inspect pin 14'},ctx);
  assert.equal(one.data.url,'https://jira.invalid/browse/'+one.data.key);
  assert.equal(two.url,'https://jira.invalid/browse/'+two.key);
  const descriptions=tasks.map(t=>t.fields.description.content.flatMap(p=>p.content));
  for(const [index,key] of [issue.key,second.key].entries()){
    const link=descriptions[index].find(item=>item.marks?.length);
    assert.match(link.text,/Open board Jira issue/);
    assert.equal(link.marks[0].attrs.href,'https://jira.invalid/browse/'+key);
  }
  descriptions[0].find(item=>item.marks?.length).marks[0].attrs.href='https://api.atlassian.com/browse/'+issue.key;
  assert.ok((await panel('pin',{componentRef:'U1',revision:'b',note:'First board only'})).data);
  const [first,other]=await Promise.all([api.health({issueKey:issue.key,includeContext:true},ctx),api.health({issueKey:second.key},ctx)]);
  assert.notEqual(first.comparison.boardId,other.comparison.boardId);
  assert.deepEqual(first.linked.map(task=>task.key),[one.data.key]);
  assert.deepEqual(other.linked.map(task=>task.key),[two.key]);
  assert.deepEqual(other.comments,[]);
  assert.equal(first.comments[0].note,'First board only');
  assert.equal(first.discussionContext.jira[0].url,'https://jira.invalid/browse/'+issue.key);
  const historical=first.discussionContext.jira.find(row=>row.key===one.data.key);
  assert.deepEqual(historical.brokenLinkTargets,[issue.key]);
  assert.match(JSON.stringify(tasks[0].fields.description),/api\.atlassian\.com/);
  assert.equal((await panel('confluence-source-link',{pageId:'71',issueKey:second.key},true)).data.url,'https://jira.invalid/wiki/pages/viewpage.action?pageId=71');
  assert.ok((await panel('confluence-source-link',{pageId:'72',issueKey:second.key},true)).error);
  assert.equal(websiteOrigin('https://api.atlassian.com'),null);
  assert.equal(websiteOrigin('https://app.cdn.prod.atlassian-dev.net'),null);
});
