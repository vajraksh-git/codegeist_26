import assert from 'node:assert/strict';
import { panel, issue, calls, storageReads, seedLibrary, configure } from './forge-fixture.mjs';
import { openReview } from '../src/pcb/open-review.mjs';

await seedLibrary();
const imported=await panel('importFromConfluence',{pageId:'71',revAAttachmentId:'att11',revBAttachmentId:'att12',gerberAttachmentIds:['att13'],artworkSlot:'b'});
assert.ok(imported.data,imported.error);
for(let i=0;i<6;i++) assert.ok((await panel('task',{componentRef:'U1',summary:'Fixture action '+i,description:'Check U1'})).data);
configure({restDelayMs:10});
const stats={};
async function run(label,op){
  const samples=[];
  for(let i=0;i<7;i++){
    calls.length=0;storageReads.length=0;
    const start=performance.now(); const response=await op(); const time=performance.now()-start;
    assert.ok(!response.error,response.error);
    if(i>1)samples.push({ms:Math.round(time*10)/10,rest:calls.length,storage:storageReads.length,bytes:Buffer.byteLength(JSON.stringify(response))});
  }
  stats[label]=samples.sort((a,b)=>a.ms-b.ms)[2];
}
const opened=(await panel('panel',{viewerOnly:true})).data;
await run('hub',()=>panel('hub',{compact:true},true));
await run('open',()=>panel('panel',{viewerOnly:true}));
await run('reopen',()=>panel('panel',{viewerOnly:true,geometryKey:opened.geometryKey}));
await run('activity',()=>panel('live',{}));
await run('decode-parse-diff',async()=>{const board=await openReview(opened);assert.equal(board.diff.length,4);return {ok:true};});
console.log(JSON.stringify(stats,null,2));
