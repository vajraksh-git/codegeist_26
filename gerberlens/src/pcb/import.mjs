import { unzipSync } from 'fflate';
import gerberParser from 'gerber-parser';
import gerberPlotter from 'gerber-plotter';
import { layerKind } from './layers.mjs';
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
  // The plotter expands step-repeat locations. Bound that work before passing it a file.
  for (const match of source.matchAll(/%SRX(\d+)Y(\d+)/gi)) {
    if (Number(match[1]) * Number(match[2]) > 256) throw Error('Gerber step-repeat exceeds 256 images.');
  }
  const parser = createGerberParser({ filetype: drill ? 'drill' : 'gerber' }),
    plotter = createGerberPlotter();
  const commands = [],
    warnings = new Set();
  const warn = (w) => {
    if (warnings.size < 8) warnings.add(w.message);
  };
  parser.on('warning', warn);
  plotter.on('warning', warn);
  let size;
  // File/aperture/object attributes are metadata. Read FileFunction below and send artwork commands to the plotter.
  const artwork = source.replace(/%T(?:F|A|O|D)[^%*]*\*%/g, '');
  // Both tracespace builds expose the same stream interface in Node and the browser.
  await new Promise((resolve, reject) => {
    parser.once('error', reject);
    plotter.once('error', reject);
    plotter.on('data', (cmd) => {
      if (cmd.type === 'size') size = cmd;
      else commands.push(cmd);
    });
    plotter.once('end', resolve);
    parser.pipe(plotter);
    parser.end(artwork);
  });
  if (!size?.box.every(Number.isFinite)) throw Error(name + ' has no plottable Gerber geometry.');
  const scale = size.units === 'in' ? 25.4 : 1;
  const [x, y, u, v] = size.box.map((n) => n * scale);
  const layer = layerKind(name, source.match(/TF\.FileFunction,([^*]+)/i)?.[1]) || 'F.Cu';
  return { name, layer, scale, commands, bounds: [x, -v, u, -y], warnings: [...warnings] };
}
export async function parseFile(name, bytes) {
  if (bytes.length > MAX_FILE) throw Error(name + ' exceeds the 12 MiB import limit.');
  if (isBoard(name)) return parseKiCad(new TextDecoder().decode(bytes), name);
  let entries;
  if (/\.zip$/i.test(name)) {
    let total = 0,
      count = 0;
    entries = Object.entries(
      unzipSync(bytes, {
        filter: (entry) => {
          if (!isArtwork(entry.name) || entry.name.startsWith('__MACOSX/')) return false;
          total += entry.originalSize;
          if (++count > 32 || total > MAX_FILE)
            throw Error('A ZIP may contain up to 32 Gerber layers totalling 12 MiB.');
          return true;
        },
      }),
    );
  } else if (isArtwork(name)) entries = [[name, bytes]];
  else throw Error('Unsupported hardware file: ' + name);
  if (!entries.length) throw Error('No supported Gerber layers in ' + name);
  const layers = [];
  for (const [filename, data] of entries) layers.push(await parseLayer(filename, data));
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
