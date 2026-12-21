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
