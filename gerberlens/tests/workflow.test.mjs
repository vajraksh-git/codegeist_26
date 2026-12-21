import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { openReview } from '../src/pcb/open-review.mjs';
import { api, ctx, issue, files, tasks, calls, panel, reset, configure } from './forge-fixture.mjs';
beforeEach(async (context) => {
  reset();
  if (!context.name.startsWith('sample and attachment')) assert.ok((await panel('sample')).data);
});
test('sample and attachment import use the same Jira bytes, parser, storage and diff', async () => {
  const r = await panel('sample');
  assert.equal(r.error, undefined);
  assert.equal(r.data.files.length, 3);
  assert.ok(r.data.sourcePack);
  const openedSample = await openReview(r.data);
  assert.equal(openedSample.diff.length, 4);
  for (const f of r.data.files)
    assert.deepEqual(
      files.get(f.id),
      await readFile(join(fileURLToPath(new URL('../samples/', import.meta.url)), f.name)),
    );
  const upload = await panel('import', r.data.selection);
  const openedUpload = await openReview(upload.data);
  assert.deepEqual(openedSample.boards, openedUpload.boards);
  const retry = await panel('sample');
  assert.equal(retry.data.files.length, 3);
  const bad = await panel('import', { a: 'other-issue-attachment' });
  assert.match(bad.error, /valid issue attachment/);
  const openedPanel = await openReview((await panel('panel')).data);
  assert.deepEqual(openedPanel.boards, openedSample.boards);
});
test('all agent reads enforce visibility and map only caller-visible issue IDs', async () => {
  const input = { issueKey: issue.key, projectKey: 'HW' };
  const summary = await api.summary(input, ctx),
    diff = await api.diff(input, ctx),
    health = await api.health(input, ctx);
  assert.equal(summary.componentCount, 19);
  assert.equal(diff.changes.length, 4);
  assert.deepEqual(
    health.generalJiraWork.map((i) => i.key),
    ['HW-2'],
  );
  assert.ok(calls.some(([actor, path]) => actor === 'app' && path.includes('search/jql')));
  assert.match((await api.health({ ...input, projectKey: 'WRONG' }, ctx)).error, /different project/);
  assert.match((await api.summary(input, {})).error, /authenticated/);
  configure({ allow: false });
  assert.match((await api.summary(input, ctx)).error, /404/);
  configure({ allow: true });
});
test('board issue matching includes linked work and exact tags without leaking shared designators', async () => {
  const { boardIssues } = await import('../src/jira.js');
  const client = {
    async requestJira(_route, options) {
      const jql = JSON.parse(options.body).jql;
      assert.match(jql, /parent = PD-7 OR issue in linkedIssues\("PD-7"\)/);
      return Response.json({ issues: [{ key: 'OPS-2', fields: { summary: 'Review enclosure' } }] });
    },
  };
  const ticket = (key, summary, labels = []) => ({ key, fields: { summary, labels } });
  const related = await boardIssues(
    client,
    client,
    { key: 'PD-7' },
    ['Controller (B).kicad_pcb'],
    [
      ticket('PD-6', 'PD-5: U1 pinout'),
      ticket('PD-8', 'PD-70: U1 pinout'),
      ticket('PD-9', 'PD-7: U1 pinout'),
      ticket('PD-10', 'Check U1 on Controller (B).kicad_pcb.'),
      ticket('PD-11', 'Check J1', ['pd-7']),
      ticket('PD-7', 'PD-7 design review of U1'),
    ],
  );
  assert.deepEqual(
    related.map((row) => row.key),
    ['OPS-2', 'PD-9', 'PD-10', 'PD-11'],
  );
});
test('concurrent spatial pins, safe subtask creation, repeat clicks, resolution and hub', async () => {
  const input = { issueKey: issue.key, componentRef: 'U1', note: 'Verify pin 14', severity: 'warning' };
  const [one, two] = await Promise.all([
    api.pin(input, ctx),
    api.pin({ ...input, note: 'Review the harness' }, ctx),
  ]);
  assert.deepEqual([one.number, two.number].sort(), [1, 2]);
  assert.equal((await panel('pins')).data.length, 2);
  const first = await panel('task', { number: 1 });
  assert.equal(first.data.key, 'HW-10');
  assert.equal(tasks[0].fields.parent.key, issue.key);
  assert.match(JSON.stringify(tasks[0].fields.description), /PA2 → PA5/);
  assert.equal((await panel('task', { number: 1 })).data.key, 'HW-10');
  assert.equal(tasks.length, 1);
  await panel('resolve', { number: 1 });
  const hub = await panel('hub', {}, true);
  assert.equal(hub.data.boards[0].openPins, 1);
  assert.equal(hub.data.boards[0].components, 19);
  assert.equal(hub.data.blockers,undefined);
});
test('task fallback handles both a missing type and a rejected parent, atomically linking the ECO', async () => {
  const input = {
    issueKey: issue.key,
    componentRef: 'J1',
    summary: 'Check USB opening',
    description: 'Confirm fit',
  };
  configure({ subAvailable: false });
  const r = await api.task(input, ctx);
  assert.equal(r.type, 'Task');
  assert.equal(tasks.at(-1).update.issuelinks[0].add.outwardIssue.key, issue.key);
  assert.match(JSON.stringify(tasks.at(-1).fields.description), /2.5 mm/);
  configure({ subAvailable: true, rejectSub: true });
  assert.equal((await api.task({ ...input, summary: 'Second opening' }, ctx)).type, 'Task');
  assert.equal(tasks.length, 2);
  assert.match((await api.pin({ ...input, componentRef: 'XYZ99' }, ctx)).error, /Unknown component/);
});
test('deleted or hidden source attachments invalidate stored board access', async () => {
  issue.fields.attachment.pop();
  assert.equal((await panel('panel')).data.stale, true);
  assert.match((await api.summary({ issueKey: issue.key }, ctx)).error, /Import/);
  assert.equal((await panel('hub', {}, true)).data.boards.length, 0);
});

test('a lost Jira create response recovers the original linked issue on retry', async () => {
  const input = {
    issueKey: issue.key,
    componentRef: 'U1',
    summary: 'Verify pin map',
    description: 'Check PA5',
  };
  configure({ loseReply: true });
  assert.match((await api.task(input, ctx)).error, /Connection closed/);
  configure({ loseReply: false });
  assert.equal((await api.task(input, ctx)).key, 'HW-10');
  assert.equal(tasks.length, 1);
});

test('discussion retries, reopening, editable Jira task and association failure recovery',async()=>{
  const {failNextAssociation,failNextPin}=await import('./forge-fixture.mjs');
  const input={componentRef:'U1',revision:'a',type:'question',note:'Check alternate net',requestId:'same-comment-request'};
  assert.ok((await panel('pin',{...input,note:' '})).error);
  failNextPin();assert.match((await panel('pin',input)).error,/Comment storage failed/);assert.equal((await panel('pins')).data.length,0);
  const first=(await panel('pin',input)).data;assert.equal(first.author,'Fixture reviewer');assert.equal(first.type,'question');
  const retries=await Promise.all([panel('pin',input),panel('pin',input)]);assert.ok(retries.every(r=>r.data.number===first.number));assert.equal((await panel('pins')).data.length,1);
  assert.equal((await panel('resolve',{number:first.number})).data.resolved,true);
  assert.equal((await panel('resolve',{number:first.number,resolved:false})).data.resolved,false);
  const options=(await panel('task-options')).data;assert.equal(options.priorities[0].name,'High');
  const draft={number:first.number,summary:'Edited title',description:'Edited description',priority:'1',assignee:'fixture-assignee',requestId:'task-operation'};
  failNextAssociation();const pending=(await panel('task',draft)).data;assert.ok(pending.associationPending);assert.equal(tasks.length,1);
  const recovered=(await panel('task',draft)).data;assert.equal(recovered.key,pending.key);assert.equal(tasks.length,1);
  assert.equal(tasks[0].fields.summary,'Edited title');assert.equal(tasks[0].fields.priority.id,'1');assert.equal(tasks[0].fields.assignee.accountId,'fixture-assignee');
  assert.match(JSON.stringify(tasks[0].fields.description),/PowerCtrl_RevA/);assert.doesNotMatch(JSON.stringify(tasks[0].fields.description),/[a-f0-9]{64}/);
  assert.equal((await panel('pins')).data[0].task,recovered.key);assert.equal((await panel('live')).data.reviewTasks[0].status,'To Do');
  tasks[0].fields.status={name:'In Progress',statusCategory:{key:'indeterminate'}};assert.equal((await panel('live')).data.reviewTasks[0].status,'In Progress');
});
