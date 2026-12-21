import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { zipSync } from 'fflate';
import { parseFile, MAX_FILE } from '../src/pcb/import.mjs';
import { layerKind } from '../src/pcb/layers.mjs';
import { availableLayers, artworkKind, isVisible } from '../static/frontend/src/viewer-layers.mjs';
import { cameraFor, toScreen, toWorld, zoomAt, measurement, displayLength } from '../static/frontend/src/viewer-geometry.mjs';
import { bomCsv } from '../static/frontend/src/viewer-export.mjs';

const fixture = name => readFile(new URL('./fixtures/fabrication/' + name, import.meta.url));
const close = (a, b) => assert.ok(Math.abs(a-b)<0.002, `${a} differs from ${b}`);

test('top/bottom coordinate transform, cursor-anchored zoom and 3-4-5 measurement', () => {
  const box = [10,20,110,70], size = {width:800,height:480}, pan = {x:11,y:-30,zoom:1.5};
  const top = cameraFor(box,size,pan), bottom = cameraFor(box,size,pan,true);
  const point = [24,36];
  for (const camera of [top,bottom]) {
    const screen=toScreen(camera,point);
    toWorld(camera,screen).forEach((value,i)=>close(value,point[i]));
    const zoomed=cameraFor(box,size,zoomAt(pan,1.8,size,screen),camera.sx<0);
    toScreen(zoomed,point).forEach((value,i)=>close(value,screen[i]));
  }
  close(toScreen(top,point)[0]+toScreen(bottom,point)[0],2*(size.width/2+pan.x));
  assert.deepEqual(measurement([10,20],[13,24],'kicad'),{distance:5,dx:3,dy:4});
  assert.deepEqual(measurement([10,-20],[13,-24],'gerber'),{distance:5,dx:3,dy:4});
  assert.equal(displayLength(25.4,'in'),'1.0000');
});

test('X2 attributes override filenames; individual files, inch copper and drill hits align', async () => {
  const names=['profile.gko','top.gbr','bottom.gbr','mask.gbr','board-PTH.drl','board-NPTH.drl'];
  const boards=await Promise.all(names.map(async name=>[name,await fixture(name)]));
  const board=await parseFile('fabrication.zip',zipSync(Object.fromEntries(boards)));
  assert.deepEqual(board.layers.map(l=>l.layer),['Edge.Cuts','F.Cu','B.Cu','F.Mask','PTH','NPTH']);
  assert.deepEqual(board.components,[]);
  const [outline,top,bottom,mask,pth,npth]=board.layers;
  close(outline.bounds[2]-outline.bounds[0],40.1);
  close(bottom.commands.find(c=>c.type==='pad').x*bottom.scale,5);
  close(top.commands.find(c=>c.type==='pad').x*top.scale,5);
  close(pth.commands.find(c=>c.type==='pad').y*pth.scale,5);
  close(npth.commands.find(c=>c.type==='pad').y*npth.scale,15);
  assert.equal(pth.coordinatesVerified,true);
  assert.equal(npth.coordinatesVerified,true);
  assert.equal(layerKind('misnamed.gbl','Copper,L1,Top'),'F.Cu');
  assert.equal(layerKind('layer.gbr'),null);
  assert.equal(layerKind('layer.gbr','Copper,L3,Inr'),'In2.Cu');
  const layers=availableLayers(board);
  assert.equal(new Set(layers.map(l=>l.id)).size,6);
  const overrides={[layers[1].id]:'B.Cu'};
  assert.equal(artworkKind(top,1,overrides),'B.Cu');
  assert.equal(availableLayers(board,null,overrides)[1].detected,'F.Cu');
  const isolated=Object.fromEntries(layers.map(l=>[l.id,l.id===layers[4].id]));
  assert.equal(layers.filter(l=>isVisible(l.id,isolated)).length,1);
});

test('KiCad parsed net geometry, rotated footprint, genuine BOM and spreadsheet-safe cells', async () => {
  const source=Buffer.from('(kicad_pcb (layers (0 "F.Cu" signal) (31 "B.Cu" signal)) (net 1 "DATA") (footprint "lib:fp" (layer "F.Cu") (at 10 20 90) (property "Reference" "U1") (property "Value" "=1+1") (pad "1" thru_hole rect (at 2 0 90) (size 1 2) (drill 0.5) (layers "*.Cu" "*.Mask") (net 1))) (segment (start 10 18) (end 13 14) (width 0.2) (layer "B.Cu") (net 1)))');
  const board=await parseFile('rotated.kicad_pcb',source);
  assert.equal(board.graphics[0].net,'DATA');
  assert.deepEqual([board.components[0].pads[0].x,board.components[0].pads[0].y],[10,18]);
  assert.ok(availableLayers(board).some(l=>l.kind==='PTH'));
  assert.match(bomCsv(board),/"U1","'=1\+1","lib:fp","","1"/);
  assert.ok(!availableLayers(board).some(l=>l.kind==='F.Mask'));
});

test('invalid or oversized geometry and archives are rejected', async () => {
  await assert.rejects(parseFile('missing-units.gbr',Buffer.from('%FSLAX24Y24*%%ADD10C,0.1*%D10*X1000Y1000D03*M02*')),/units/);
  await assert.rejects(parseFile('missing-units.drl',Buffer.from('M48\nT01C0.1\n%\nT01\nX1000Y1000\nM30')),/units/);
  await assert.rejects(parseFile('large.zip',zipSync({'huge.gbr':new Uint8Array(MAX_FILE+1)})),/12 MiB/);
  await assert.rejects(parseFile('malformed.kicad_pcb',Buffer.from('(kicad_pcb (gr_line (start 1 2) (end NaN 0) (layer "Edge.Cuts")))')),/coordinate/);
});

test('Excellon identifies plated metadata and flags presumed integer scale as preview only', async () => {
  const bytes = Buffer.from('M48\n;TYPE=NON_PLATED\nMETRIC,TZ\nT01C0.8\n%\nT01\nX001000Y002000\nM30\n');
  const layer = (await parseFile('drills.drl', bytes)).layers[0];
  assert.equal(layer.layer,'NPTH');
  assert.equal(layer.coordinatesVerified,false);
  assert.match(layer.warnings.join(' '),/Measurements unavailable/);
});
