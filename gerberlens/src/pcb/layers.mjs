export const layerLabels = {
  'F.Cu': 'Top copper', 'B.Cu': 'Bottom copper', 'In.Cu': 'Inner copper',
  'F.SilkS': 'Top silkscreen', 'B.SilkS': 'Bottom silkscreen',
  'F.Mask': 'Top solder mask', 'B.Mask': 'Bottom solder mask', Mask: 'Solder mask',
  'F.Paste': 'Top paste', 'B.Paste': 'Bottom paste', Paste: 'Paste',
  'Edge.Cuts': 'Board outline', Drill: 'Drill (plating unspecified)',
  PTH: 'Plated drill', NPTH: 'Non-plated drill', Unknown: 'Unclassified artwork',
};
export function layerLabel(layer) {
  return layerLabels[layer] || (/^In\d+\.Cu$/.test(layer) ? 'Inner copper ' + layer.match(/\d+/)[0] : layer);
}
export function layerKind(name, fileFunction = '') {
  const extension = name.split('.').at(-1).toLowerCase();
  const attribute = fileFunction.toLowerCase();
  const side = /(?:^|,)(?:bot|bottom)(?:,|$)/.test(attribute) ? 'B' : /(?:^|,)top(?:,|$)/.test(attribute) ? 'F' : '';
  if (/^nonplated|^non-plated/.test(attribute)) return 'NPTH';
  if (/^plated/.test(attribute)) return 'PTH';
  if (/^profile/.test(attribute)) return 'Edge.Cuts';
  if (/^copper/.test(attribute)) {
    if (side) return side + '.Cu';
    const inner = attribute.match(/(?:^|,)l(\d+),inr/);
    return inner && Number(inner[1]) > 1 ? 'In' + (Number(inner[1]) - 1) + '.Cu' : null;
  }
  if (/^soldermask/.test(attribute)) return side ? side + '.Mask' : 'Mask';
  if (/^paste/.test(attribute)) return side ? side + '.Paste' : 'Paste';
  if (/^legend/.test(attribute)) return side ? side + '.SilkS' : null;
  if (attribute) return null;
  const byExtension = { gtl: 'F.Cu', gbl: 'B.Cu', gto: 'F.SilkS', gbo: 'B.SilkS', gts: 'F.Mask', gbs: 'B.Mask', gko: 'Edge.Cuts', gm1: 'Edge.Cuts' };
  if (extension === 'drl') {
    if (/(?:^|[_.-])(?:npth|non[-_ ]?plated)(?:[_.-]|$)/i.test(name)) return 'NPTH';
    if (/(?:^|[_.-])pth(?:[_.-]|$)/i.test(name)) return 'PTH';
    return 'Drill';
  }
  if (/^g[12]$/.test(extension)) return 'In' + extension.slice(1) + '.Cu';
  if (byExtension[extension]) return byExtension[extension];
  const inner = name.match(/(?:inner|in)[_. -]?(\d+)[_. -]?(?:cu|copper)?/i);
  if (inner) return 'In' + Number(inner[1]) + '.Cu';
  const bottom = /bottom|(?:^|[_.-])b[_.-]/i.test(name);
  const top = /top|(?:^|[_.-])f[_.-]/i.test(name);
  const prefix = bottom ? 'B' : top ? 'F' : '';
  if (/soldermask|[fb][._-]mask/i.test(name)) return prefix ? prefix + '.Mask' : 'Mask';
  if (/paste/i.test(name)) return prefix ? prefix + '.Paste' : 'Paste';
  if (/profile|edge[_. -]?cuts|outline/i.test(name)) return 'Edge.Cuts';
  if (/legend|silk/i.test(name)) return prefix ? prefix + '.SilkS' : null;
  if (/copper|[fb][_.-]cu/i.test(name)) return prefix ? prefix + '.Cu' : null;
  return null;
}
export const fileLabel = (name) => /\.zip$/i.test(name) ? 'Fabrication ZIP' : layerLabel(layerKind(name) || 'Unknown');
