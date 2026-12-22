import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {zipSync} from 'fflate';
import * as THREE from 'three';
import {parseFile,combineArtwork} from '../src/pcb/import.mjs';
import {resolveModelReference} from '../src/pcb/model-assets.mjs';
import {boardShapes} from '../static/frontend/src/board-3d-geometry.mjs';
import {parseLocalModel,componentModelTransform} from '../static/frontend/src/model-3d.mjs';
import {boardChatPrompt} from '../static/frontend/src/rovo-context.mjs';
import {panel,files,issue,reset} from './forge-fixture.mjs';
const fixture=name=>readFile(new URL('./fixtures/3d/'+name,import.meta.url));
async function packageBytes(){return zipSync({'project/fixture.kicad_pcb':await fixture('fixture.kicad_pcb'),'project/models/top.wrl':await fixture('top.wrl'),'project/models/bottom.stl':await fixture('bottom.stl')});}
const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-6,a+' != '+b);
test('standalone PCB has real outline, cutout and drill mesh contours, but no supplied models',async()=>{
  const board=await parseFile('fixture.kicad_pcb',await fixture('fixture.kicad_pcb'));
  const shape=boardShapes(board);
  assert.equal(shape.shapes.length,1);assert.equal(shape.contours.length,2);assert.equal(shape.drillCount,2);
  assert.equal(shape.shapes[0].holes.length,3);assert.equal(board.thickness,1.6);
  assert.equal(board.modelAssets,undefined);
});
test('separate Gerber and drill layers yield source perimeter and 3 true drill holes with unknown thickness',async()=>{
  const names=['profile.gko','top.gbr','bottom.gbr','mask.gbr','board-PTH.drl','board-NPTH.drl'];
  const board=combineArtwork(await Promise.all(names.map(async name=>parseFile(name,await readFile(new URL('./fixtures/fabrication/'+name,import.meta.url))))));
  const shape=boardShapes(board);
  assert.equal(shape.shapes.length,1);assert.equal(shape.drillCount,3);assert.equal(board.thickness,undefined);
  assert.ok(shape.warnings.some(w=>w.includes('unknown')));
});
test('ZIP resolves only local referenced VRML/STL assets and loads actual geometry with distinct units',async()=>{
  const board=await parseFile('project.zip',await packageBytes());
  assert.equal(board.format,'kicad');assert.equal(board.modelAssets.length,2);
  const [top,bottom]=board.components;
  assert.equal(top.models[0].status,'resolved');assert.equal(bottom.models[0].status,'resolved');
  assert.equal(board.components.at(-1).models[0].status,'unsupported');
  const vrml=parseLocalModel(board.modelAssets.find(a=>a.format==='wrl'));
  const stl=parseLocalModel(board.modelAssets.find(a=>a.format==='stl'));
  assert.ok(vrml.vertices>10);assert.equal(vrml.unitScale,2.54);assert.equal(stl.vertices,12);assert.equal(stl.unitScale,1);
  const a=new THREE.Vector3(1,0,0).applyMatrix4(componentModelTransform(top,top.models[0],board.thickness,vrml.unitScale));
  close(a.x,20);close(a.y,-10+2.54);close(a.z,1.6);
  const offset=new THREE.Vector3().applyMatrix4(componentModelTransform(bottom,bottom.models[0],board.thickness,1));
  close(offset.x,24+Math.cos(Math.PI/6)+2*Math.sin(Math.PI/6));close(offset.y,-12+Math.sin(Math.PI/6)-2*Math.cos(Math.PI/6));close(offset.z,-.1);
  const transformed=new THREE.Vector3(0,0,1).applyMatrix4(componentModelTransform(bottom,bottom.models[0],board.thickness,1));
  close(transformed.z,-1.1);
  const scaled=new THREE.Vector3(1,0,0).applyMatrix4(componentModelTransform(bottom,bottom.models[0],board.thickness,1));
  close(scaled.x-offset.x,.5);close(scaled.y-offset.y,Math.sqrt(3)/2);
  assert.equal(resolveModelReference('${KICAD9_3DMODEL_DIR}/x/a.wrl','board.kicad_pcb',['one/x/a.wrl','two/x/a.wrl']).status,'ambiguous');
  assert.equal(resolveModelReference('https://example.com/a.wrl','board.kicad_pcb',[]).status,'external');
  assert.throws(()=>parseLocalModel({format:'wrl',data:btoa('#VRML V2.0 utf8\nInline { url "https://example.com/model.wrl" }')}),/self-contained/);
  assert.throws(()=>parseLocalModel({format:'wrl',data:btoa('#VRML V2.0 utf8\nDEF group Group { children [] } USE group')}),/scene-node reuse/);
});
test('ZIP PCB sources register under the PCB slot and remain immutable',async()=>{
  reset();const bytes=await packageBytes();files.set('992',Buffer.from(bytes));issue.fields.attachment.push({id:'992',filename:'project.zip',size:bytes.length});
  const wrong=await panel('import',{art:['992']});assert.match(wrong.error,/PCB document/);
  const result=await panel('import',{a:'992'});assert.ok(result.data,result.error);
  assert.ok((await panel('import',{art:['992']})).error);
  assert.deepEqual((await panel('panel')).data.ids,result.data.ids);
});
test('Rovo context is concise human-readable and includes exact authorized comparison identifiers',()=>{
  const prompt=boardChatPrompt({issueKey:'HW-22',boardName:'Motor board',boardId:'board-id',comparisonId:'comparison-id',revisionSlot:'b',componentRef:'U1'});
  assert.match(prompt,/issueKey HW-22/);assert.match(prompt,/comparisonId comparison-id/);assert.match(prompt,/expectedBoardId board-id/);assert.match(prompt,/componentRef\): U1/);
  assert.doesNotMatch(prompt,/\{"/);assert.doesNotMatch(prompt,/expectedBaseline|expectedCandidate/);
});
