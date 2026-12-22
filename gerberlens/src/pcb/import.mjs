import { unzipSync } from 'fflate';
import gerberParser from 'gerber-parser';
import gerberPlotter from 'gerber-plotter';
import {odbEntry,parseOdbArchive} from './odb.mjs';
import { layerKind } from './layers.mjs';
import {MODEL_FORMATS,resolveModelReference,encodeAsset} from './model-assets.mjs';
import { bounds, parseKiCad } from './kicad.mjs';

const createGerberParser = typeof gerberParser === 'function' ? gerberParser : gerberParser?.default;
const createGerberPlotter = typeof gerberPlotter === 'function' ? gerberPlotter : gerberPlotter?.default;

export const MAX_FILE = 12 * 1024 * 1024;
export const isBoard = (name) => /\.kicad_pcb$/i.test(name);
export const isArtwork = (name) => /\.(gbr|gtl|gbl|gko|gto|gbo|gts|gbs|drl|gm1|g1|g2)$/i.test(name);
export const supported = (name) => isBoard(name) || isArtwork(name) || /\.zip$/i.test(name);

async function parseLayer(name, bytes) {
  const source = new TextDecoder().decode(bytes);
  const drill = /\.drl$/i.test(name);
  if (drill && !/(?:M48|^T\d+C[\d.]+)/im.test(source))
    throw Error(name + ' is missing an Excellon drill header.');
  if (!drill && !/%(?:FS|MO|ADD)/i.test(source))
    throw Error(name + ' is missing an RS-274X parameter block.');
  if (drill && !/^(?:METRIC|INCH|M71|M72)\b|^;FORMAT=.*\/\s*(?:metric|inch)\s*\//im.test(source))
    throw Error(name + ' must declare Excellon coordinate units.');
  if (!drill && !/%MO(?:MM|IN)\*%|G7[01]\*/i.test(source))
    throw Error(name + ' must declare Gerber coordinate units.');
  // The plotter expands step-repeat locations. Bound that work before passing it a file.
  for (const match of source.matchAll(/%SRX(\d+)Y(\d+)/gi)) {
    if (Number(match[1]) * Number(match[2]) > 256) throw Error('Gerber step-repeat exceeds 256 images.');
  }
  const parser = createGerberParser({ filetype: drill ? 'drill' : 'gerber' }),
    plotter = createGerberPlotter();
  const commands = [],
    warnings = new Set();
  // Integer drill coordinates need an explicit digit format for reliable measurements.
  const hasIntegerDrillCoordinates = drill && /[XY][+-]?\d+(?![\d.])/.test(source.replace(/^;.*$/gm, ''));
  const explicitDrillFormat = /^(?:METRIC|INCH)[^\r\n]*,0+\.0+|^;FILE_FORMAT=\d:\d|^;FORMAT=\{\d:\d\//m.test(source);
  const explicitSuppression = /^(?:METRIC|INCH|M71|M72),[LT]Z\b|^;FORMAT=.*\b(?:leading|trailing|keep)\b/m.test(source);
  const coordinatesVerified = !hasIntegerDrillCoordinates || (explicitDrillFormat && explicitSuppression);
  if (!coordinatesVerified) warnings.add('Integer drill coordinates lack an explicit format or zero suppression. Measurements unavailable.');
  const warn = (w) => {
    if (warnings.size < 8) warnings.add(w.message);
  };
  parser.on('warning', warn);
  plotter.on('warning', warn);
  let size;
  // File/aperture/object attributes are metadata. Read FileFunction below and send artwork commands to the plotter.
  const artwork = drill ? source : source.replace(/%([^%]*)%/g, (_, block) => {
    const commands = block.split('*').filter(command => !/^\s*T[FAOD]/i.test(command)).join('*');
    return commands.trim() ? '%' + commands + '%' : '';
  });
  // Both tracespace builds expose the same stream interface in Node and the browser.
  await new Promise((resolve, reject) => {
    parser.once('error', reject);
    plotter.once('error', reject);
    plotter.on('data', (cmd) => {
      if (cmd.type === 'size') size = cmd;
      else if (commands.length < 250000) commands.push(cmd);
      else {
        reject(Error(name + ' exceeds the supported artwork command limit.'));
        parser.destroy();
        plotter.destroy();
      }
    });
    plotter.once('end', resolve);
    parser.pipe(plotter);
    parser.end(artwork);
  });
  if (!size?.box?.every(Number.isFinite) || !['in', 'mm'].includes(size.units))
    throw Error(name + ' has no plottable geometry with known units.');
  const scale = size.units === 'in' ? 25.4 : 1;
  const [x, y, u, v] = size.box.map((n) => n * scale);
  if ([x, y, u, v].some(n => Math.abs(n) > 100000) || x > u || y > v)
    throw Error(name + ' has invalid or excessively large geometry.');
  const functionAttribute = source.match(/TF\.FileFunction,([^*]+)/i)?.[1].trim() ||
    source.match(/^;\s*#@!\s*TF\.FileFunction,([^\r\n*]+)/im)?.[1].trim() ||
    ({ PLATED: 'Plated', NON_PLATED: 'NonPlated' })[source.match(/^;TYPE=(PLATED|NON_PLATED)\b/m)?.[1]] || '';
  const layer = layerKind(name, functionAttribute) || 'Unknown';
  return { name, layer, scale, commands, bounds: [x, -v, u, -y], coordinatesVerified, warnings: [...warnings] };
}
export async function parseFile(name, bytes) {
  if (bytes.length > MAX_FILE) throw Error(name + ' exceeds the 12 MiB import limit.');
  if (isBoard(name)) return parseKiCad(new TextDecoder().decode(bytes), name);
  let entries;
  if (/\.zip$/i.test(name)) {
    let total = 0, archiveEntries = 0, modelTotal=0, models=0;
    const skippedModels=[],seenEntries=new Set();
    entries = Object.entries(
      unzipSync(bytes, {
        filter: (entry) => {
          if (++archiveEntries > 512) throw Error('ZIP contains too many entries.');
          if (entry.name.startsWith('__MACOSX/') || (!isArtwork(entry.name)&&!odbEntry(entry.name)&&!isBoard(entry.name)&&!MODEL_FORMATS.test(entry.name))) return false;
          if(entry.name.includes('\\')||entry.name.startsWith('/')||entry.name.split('/').includes('..')||/^[A-Za-z]:/.test(entry.name))throw Error('Unsafe archive entry path.');
          if(seenEntries.has(entry.name))throw Error('Duplicate archive entry path.');
          seenEntries.add(entry.name);
          if(MODEL_FORMATS.test(entry.name)){
            if(entry.originalSize>2*1024*1024||modelTotal+entry.originalSize>6*1024*1024||models>=64){skippedModels.push(entry.name);return false;}
            modelTotal+=entry.originalSize;models++;
          }
          total += entry.originalSize;
          if(total>MAX_FILE)throw Error('Extracted design data exceeds 12 MiB.');
          return true;
        },
      }),
    );
    const pcbEntries=entries.filter(([path])=>isBoard(path));
    if(pcbEntries.length>1)throw Error('A KiCad ZIP must contain exactly one PCB document.');
    if(pcbEntries.length===1){
      const [pcbPath,data]=pcbEntries[0],board=parseKiCad(new TextDecoder().decode(data),name);
      const assets=entries.filter(([path])=>MODEL_FORMATS.test(path)),paths=assets.map(([path])=>path);
      const referenced=new Set();
      for(const component of board.components)for(const model of component.models||[]){
        if(model.status==='invalid'||model.status==='hidden')continue;
        Object.assign(model,resolveModelReference(model.path,pcbPath,paths));
        if(model.assetPath)referenced.add(model.assetPath);
      }
      board.modelAssets=assets.filter(([path])=>referenced.has(path)).map(([path,data])=>({path,format:path.split('.').at(-1).toLowerCase(),data:encodeAsset(data)}));
      if(skippedModels.length)board.warnings.push(skippedModels.length+' model assets omitted by preview size/count limits.');
      return board;
    }
    entries=entries.filter(([path])=>isArtwork(path)||odbEntry(path));
  } else if (isArtwork(name)) entries = [[name, bytes]];
  else throw Error('Unsupported hardware file: ' + name);
  if (!entries.length) throw Error('No supported fabrication layers in ' + name);
  if (entries.reduce((total, [, data]) => total + data.length, 0) > MAX_FILE)
    throw Error('Extracted fabrication data exceeds 12 MiB.');
  const odb=parseOdbArchive(name,entries);
  if(odb)return odb;
  if(entries.length>32)throw Error('Choose at most 32 fabrication layers.');
  const layers = [];
  for (const [filename, data] of entries) layers.push({ ...await parseLayer(filename, data), sourceName: name });
  return {
    name,
    format: 'gerber',
    components: [],
    graphics: [],
    layers,
    bounds: bounds(layers.flatMap((l) => [l.bounds.slice(0, 2), l.bounds.slice(2)])),
    warnings: layers.flatMap((l) => l.warnings.map((w) => l.name + ' · ' + w)),
  };
}
export function combineArtwork(boards) {
  if (boards.length === 1) return boards[0];
  const layers = boards.flatMap((b) => b.layers);
  if (layers.length > 32) throw Error('Choose at most 32 fabrication layers.');
  return {
    name: layers.length + ' fabrication layers',
    format: 'gerber',
    components: [],
    graphics: [],
    layers,
    bounds: bounds(layers.flatMap((l) => [l.bounds.slice(0, 2), l.bounds.slice(2)])),
    warnings: boards.flatMap((b) => b.warnings),
  };
}
