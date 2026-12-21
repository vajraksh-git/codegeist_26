import test from 'node:test';
import assert from 'node:assert/strict';
import { api, ctx, panel, issue, tasks, reset, configure, failNextPin } from './forge-fixture.mjs';

test('tool status comes from individual Jira issue reads and discussion excerpts do not supply status or rationale', async () => {
  reset();
  const board=(await panel('fixture-import')).data;
  const created=await panel('task',{componentRef:'U1',summary:'Check U1',description:'Inspect the changed net'});
  assert.ok(created.data?.key);
  tasks[0].fields.status={name:'In Progress',statusCategory:{key:'indeterminate'}};
  configure({canReadLibrary:false});
  const status=await api.health({issueKey:issue.key,componentRef:'U1',includeContext:true},ctx);
  assert.equal(status.linked[0].status,'In Progress');
  assert.equal(status.linked[0].url,'https://jira.invalid/browse/'+created.data.key);
  assert.equal(status.discussionContext.jira[0].status,undefined);
  assert.match(status.discussionContext.rationale,/unknown/);
  assert.ok(status.discussionContext.linkedPagesUnavailable || !status.discussionContext.confluence.some(page=>page.text));
  assert.equal((await api.summary({issueKey:issue.key,expectedBoardId:board.boardId,expectedCandidate:board.ids.a},ctx)).code,'REVISION_CHANGED');
  assert.equal((await api.summary({issueKey:issue.key,componentRef:'R'},ctx)).code,'AMBIGUOUS_COMPONENT');
});

test('unconfirmed or failed comment writes leave the comparison unchanged', async () => {
  reset();
  assert.ok((await panel('fixture-import')).data);
  const input={issueKey:issue.key,componentRef:'U1',note:'Check the mapped pad',severity:'info'};
  const preview=await api.pin(input,ctx);
  assert.equal(preview.code,'CONFIRMATION_REQUIRED');
  assert.equal(preview.proposed.note,input.note);
  assert.equal((await panel('pins')).data.length,0);
  assert.equal((await api.pin({...input,confirmed:true,expectedComparisonId:'wrong'},ctx)).code,'REVISION_CHANGED');
  failNextPin();
  assert.match((await api.pin({...input,confirmed:true,expectedComparisonId:preview.comparisonId},ctx)).error,/storage failed/i);
  assert.equal((await panel('pins')).data.length,0);
});
