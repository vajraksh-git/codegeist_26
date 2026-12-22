import { boardSummary } from '../../../src/pcb/review.mjs';

// Escape spreadsheet formula prefixes in strings imported from untrusted CAD files.
const csvCell = (value) => {
  let text = String(value ?? '');
  if (/^[\s]*[=+\-@]/.test(text)) text = "'" + text;
  return '"' + text.replace(/"/g, '""') + '"';
};

export function bomCsv(board) {
  const rows = boardSummary(board, []).bom.map(row => [row.refs.join(', '), row.value, row.footprint, row.part, row.quantity]);
  return [['References', 'Value', 'Footprint', 'Manufacturer part number', 'Quantity'], ...rows].map(row => row.map(csvCell).join(',')).join('\r\n') + '\r\n';
}

export function downloadBlob(blob, name) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = name;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

export function layerDifferenceCsv({older,newer,layer,alignment,result}) {
  const rows=[['Older','Newer','Layer','Pixel pitch (mm)','Older only pixels','Newer only pixels','Common pixels','Older omitted pads','Newer omitted pads','X translation (mm)','Y translation (mm, down)','Rotation (degrees)'],
    [older,newer,layer,result.pitch,result.removed,result.added,result.common,result.omittedOlder,result.omittedNewer,alignment.x,alignment.y,alignment.angle]];
  return rows.map(row=>row.map(csvCell).join(',')).join('\r\n')+'\r\n';
}

export function layerReportHtml({older,newer,layer,alignment,result}) {
  const escape=value=>String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  return '<!doctype html><html lang="en"><meta charset="utf-8"><title>GerberLens layer report</title>'+
    '<style>body{font:14px system-ui;margin:32px;color:#18242b}img{max-width:100%;background:#101820}dt{font-weight:bold}dd{margin-bottom:8px}@media print{body{margin:0}img{print-color-adjust:exact}}</style>'+
    '<h1>GerberLens layer report</h1><dl><dt>Older</dt><dd>'+escape(older)+'</dd><dt>Newer</dt><dd>'+escape(newer)+'</dd><dt>Layer</dt><dd>'+escape(layer)+'</dd>'+
    '<dt>Raster pitch</dt><dd>'+result.pitch.toFixed(4)+' mm/pixel (approximate plotted geometry)</dd><dt>Alignment</dt><dd>'+
    escape(alignment.x)+' mm X, '+escape(alignment.y)+' mm Y (down), '+escape(alignment.angle)+'°</dd>'+
    '<dt>Older only / Newer only / Common</dt><dd>'+result.removed+' / '+result.added+' / '+result.common+' pixels</dd><dt>Unsupported pad outlines omitted</dt><dd>'+result.omittedOlder+' / '+result.omittedNewer+'</dd></dl>'+
    '<p style="color:#c13c43">Older only (red)</p><p style="color:#168c56">Newer only (green)</p><img alt="Layer geometry XOR" src="'+result.canvas.toDataURL('image/png')+'"></html>';
}
