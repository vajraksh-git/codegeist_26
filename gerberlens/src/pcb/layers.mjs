export const layerLabels = {
  'F.Cu': 'Top Copper',
  'B.Cu': 'Bottom Copper',
  'In.Cu': 'Inner Copper',
  'F.SilkS': 'Silkscreen',
  'Edge.Cuts': 'Outline',
  Mask: 'Solder mask',
  Drill: 'Drill hits',
};
export function layerKind(name, fileFunction = '') {
  const extension = name.split('.').at(-1).toLowerCase();
  const byExtension = {
    gtl: 'F.Cu',
    gbl: 'B.Cu',
    g1: 'In.Cu',
    g2: 'In.Cu',
    gto: 'F.SilkS',
    gbo: 'F.SilkS',
    gts: 'Mask',
    gbs: 'Mask',
    gko: 'Edge.Cuts',
    gm1: 'Edge.Cuts',
    drl: 'Drill',
  };
  if (byExtension[extension]) return byExtension[extension];
  const hint = name + ' ' + fileFunction;
  if (/soldermask|[fb][._-]mask/i.test(hint)) return 'Mask';
  if (/profile|edge[_. -]?cuts|outline/i.test(hint)) return 'Edge.Cuts';
  if (/legend|silk/i.test(hint)) return 'F.SilkS';
  if (/inner|in\d+[_.-]cu|,inr/i.test(hint)) return 'In.Cu';
  if (/bottom|b[_.-]cu|,bot/i.test(hint)) return 'B.Cu';
  if (/copper|f[_.-]cu|top/i.test(hint)) return 'F.Cu';
  return null;
}
export const fileLabel = (name) =>
  /\.zip$/i.test(name) ? 'Fabrication ZIP' : layerLabels[layerKind(name)] || 'Gerber layer';
