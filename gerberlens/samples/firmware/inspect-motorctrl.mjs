import {readFile} from 'node:fs/promises';
import {parseFile} from '../../src/pcb/import.mjs';
import {diffBoards} from '../../src/pcb/review.mjs';
const [baseline,candidate]=process.argv.slice(2);
if(!baseline||!candidate) throw Error('Supply the two MotorCtrl KiCad files in review order.');
const config=JSON.parse(await readFile(new URL('./motorctrl-demo.json',import.meta.url),'utf8'));
const [a,b]=await Promise.all([baseline,candidate].map(async path=>parseFile(path,await readFile(path))));
const changes=diffBoards(a,b,true).filter(change=>change.ref===config.component);
for(const [pin,expected] of Object.entries(config.pads)) {
  const change=changes.find(c=>c.field==='Pin '+pin);
  console.log(JSON.stringify({component:config.component,pin,fixtureExpectation:expected,observed:change||null,investigationRequired:!!change&&change.after!==expected}));
}
console.log('Read-only comparison against illustrative firmware expectations. No source changes or physical validation.');
