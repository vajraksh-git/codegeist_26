import test from 'node:test';
import assert from 'node:assert/strict';
import {parseKiCadDocument} from '../src/pcb/design-documents.mjs';
import {parseKiCad} from '../src/pcb/kicad.mjs';

test('modern schematic renders embedded symbol primitives, wires and reference identity',()=>{
  const doc=parseKiCadDocument('main.kicad_sch',`(kicad_sch
    (version 20231120)
    (lib_symbols (symbol "Device:R" (symbol "R_0_1" (rectangle (start -1 2)(end 1 -2)))
      (symbol "R_1_1" (pin passive line (at 0 4 270)(length 2)(number "1")))))
    (wire (pts (xy 10 10)(xy 10 20)))
    (symbol (lib_id "Device:R")(at 10 20 0)(unit 1)(property "Reference" "R1")(property "Value" "10k"))
    (sheet (at 40 40)(size 10 10)(property "Sheetfile" "child.kicad_sch")))`);
  assert.equal(doc.parts[0].ref,'R1');
  assert.equal(doc.parts[0].resolved,true);
  assert.ok(doc.parts[0].graphics.length>=3);
  assert.deepEqual(doc.geometry[0].points,[[10,10],[10,20]]);
  assert.deepEqual(doc.sheets,['child.kicad_sch']);
});
test('legacy schematic preserves actual wire endpoints and unresolved reference',()=>{
  const doc=parseKiCadDocument('legacy.sch',`EESchema Schematic File Version 4
$Comp
L Device:R R1
P 1000 2000
F 1 "10k" H 1000 2000 50 0000 C CNN
$EndComp
Wire Wire Line
  1000 2000 2000 2000
$EndSCHEMATC`);
  assert.equal(doc.parts[0].ref,'R1');
  assert.equal(doc.parts[0].resolved,false);
  assert.equal(doc.geometry[0].points[1][0],50.8);
});
test('library and project documents expose source geometry and physical metadata',()=>{
  const lib=parseKiCadDocument('sample.kicad_sym','(kicad_symbol_lib (symbol "R" (symbol "R_0_1" (rectangle (start 0 0)(end 1 2)))))');
  assert.equal(lib.symbols[0].graphics.length,1);
  const fp=parseKiCadDocument('sample.kicad_mod','(footprint "Sample" (layer "F.Cu") (pad "1" smd rect (at 1 2)(size 1 1)(layers "F.Cu")) (property "Reference" "REF**"))');
  assert.equal(fp.board.components[0].pads[0].x,1);
  const proj=parseKiCadDocument('sample.kicad_pro','{"meta":{"version":1},"net_settings":{"classes":[{"name":"Default","clearance":0.2}]}}');
  assert.equal(proj.netclasses[0].clearance,.2);
  const pcb=parseKiCad('(kicad_pcb (general (thickness 1.6))(setup(stackup(layer "F.Cu"(type "copper")(thickness 0.035))(layer "dielectric 1"(type "core")(material "FR4")(thickness 1.53))))(gr_rect(start 0 0)(end 10 20)(layer "Edge.Cuts")))', 'stackup.kicad_pcb');
  assert.equal(pcb.thickness,1.6);assert.equal(pcb.stackup[1].material,'FR4');
  assert.throws(()=>parseKiCadDocument('wrong.kicad_sch','(kicad_pcb)'));
});
