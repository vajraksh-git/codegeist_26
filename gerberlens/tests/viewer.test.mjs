import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { zipSync } from 'fflate';
import { parseFile, MAX_FILE } from '../src/pcb/import.mjs';
import { layerKind } from '../src/pcb/layers.mjs';
import { availableLayers, artworkKind, isVisible } from '../static/frontend/src/viewer-layers.mjs';
import { cameraFor, toScreen, toWorld, zoomAt, measurement, displayLength, alignDrills, transformPoint } from '../static/frontend/src/viewer-geometry.mjs';
import { drillCenters, snapPoint } from '../static/frontend/src/pcb-geometry.mjs';
import { bomCsv } from '../static/frontend/src/viewer-export.mjs';
import { parseElectricalValue, valuesEquivalent, searchBoard } from '../static/frontend/src/value-search.mjs';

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
  assert.ok(board.layers.every(layer=>layer.sourceName==='fabrication.zip'));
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

test('unified board search normalizes electrical values, categorizes matches and handles Gerber-only boards', () => {
  assert.equal(valuesEquivalent('100nF', '0.1uF'), true);
  assert.equal(valuesEquivalent('100 nF', '0.1 uF'), true);
  assert.equal(valuesEquivalent('1k', '1000'), true);
  assert.equal(valuesEquivalent('4k7', '4.7k'), true);
  assert.equal(valuesEquivalent('100nF', '100nH'), false);
  assert.equal(parseElectricalValue('4R7').value, 4.7);

  const board = {
    format: 'kicad',
    components: [
      { ref: 'C19', value: '100nF', footprint: 'C_0603', part: 'GRM188R71C104KA01', pads: [{ pin: '1', net: 'VCC_3V3' }] },
      { ref: 'R14', value: '4.7k', footprint: 'R_0402', part: 'RC0402FR-074K7L', pads: [{ pin: '1', net: 'I2C_SDA' }] },
      { ref: 'U1', value: 'STM32G0', footprint: 'LQFP-32', part: 'STM32G031', pads: [{ pin: '14', net: 'PA5' }] },
    ],
    graphics: [],
  };

  const capByEquiv = searchBoard(board, '0.1 uF');
  assert.deepEqual(capByEquiv.components.map(c => c.ref), ['C19']);
  assert.deepEqual(capByEquiv.components[0].matchedFields, ['Value']);

  const resByRkm = searchBoard(board, '4k7');
  assert.deepEqual(resByRkm.components.map(c => c.ref), ['R14']);
  assert.ok(resByRkm.components[0].matchedFields.includes('Value'));

  const byType = searchBoard(board, 'capacitor');
  assert.deepEqual(byType.components.map(c => c.ref), ['C19']);
  assert.ok(byType.components[0].matchedFields.includes('Type'));

  const byNet = searchBoard(board, 'pa5');
  assert.deepEqual(byNet.components.map(c => c.ref), ['U1']);
  assert.deepEqual(byNet.nets.map(n => n.net), ['PA5']);

  const byPart = searchBoard(board, 'GRM188');
  assert.deepEqual(byPart.components.map(c => c.ref), ['C19']);
  assert.ok(byPart.components[0].matchedFields.includes('Part'));

  const none = searchBoard(board, 'NONEXISTENT_XYZ');
  assert.equal(none.total, 0);

  const gerber = searchBoard({ format: 'gerber', layers: [] }, 'U1');
  assert.equal(gerber.gerberOnly, true);
  assert.match(gerber.message, /unavailable for Gerber-only/);
});

test('rotated and mirrored cameras round-trip, drill alignment is a rigid transform, and bounds include translated geometry', () => {
  const size={width:620,height:450},pan={x:13,y:-7,zoom:1.2};
  for(const bottom of [false,true]) for(const rotation of [90,180,270,31]) {
    const camera=cameraFor([0,0,40,20],size,pan,bottom,rotation);
    const point=[12.4,6.8];
    toWorld(camera,toScreen(camera,point)).forEach((value,i)=>close(value,point[i]));
  }
  const older=[[1,2],[4,2]],newer=[[8,9],[8,12]];
  const fit=alignDrills(older,newer);
  close(fit.residual,0);
  older.forEach((point,i)=>transformPoint(point,fit.alignment).forEach((value,j)=>close(value,newer[i][j])));
  assert.throws(()=>alignDrills([[1,1],[1,1]],newer),/distinct/);
});
test('verified drill centers and snapping use normalized source coordinates', async()=>{
  const board=await parseFile('board-PTH.drl',await fixture('board-PTH.drl'));
  const holes=drillCenters(board);
  assert.ok(holes.length>=2);
  close(holes[0].point[0],5);close(holes[0].point[1],-5);
  assert.equal(snapPoint([5.03,-5.02],holes,.1),holes[0]);
  assert.equal(snapPoint([100,100],holes,.1),null);
});
