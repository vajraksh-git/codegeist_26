export const ACCEPT = '.kicad_pcb,.gbr,.gtl,.gbl,.gto,.gbo,.gts,.gbs,.gko,.gm1,.g1,.g2,.drl,.zip';
export const DIRECT_LIMIT = 3_500_000;
export const CHUNK_BYTES = 240 * 1024;
export const PCB_FILE = /\.kicad_pcb$/i;
export function validateUpload({ name, size }) {
  if (
    typeof name !== 'string' ||
    !name.trim() ||
    name.length > 240 ||
    /[\\/"\x00-\x1f\x7f]/.test(name) ||
    !ACCEPT.split(',').some((ext) => name.toLowerCase().endsWith(ext))
  )
    throw Error('Choose a KiCad board, Gerber layer, Excellon drill file or Gerber ZIP.');
  if (!Number.isSafeInteger(size) || size <= 0) throw Error(name + ' is empty or has an invalid size.');
  if (size > DIRECT_LIMIT)
    throw Error(
      name +
        ' exceeds 3.5 MB. Attach it with Jira’s native attachment uploader, then open Import → Jira. Choose attachments from this ticket.',
    );
}
// Explicit Rev A/B filenames take precedence over picker order. A single board opens by itself.
export function uploadSelection(files, explicitOrder = false) {
  const pcb = files.filter((f) => f.format?f.format==='kicad':PCB_FILE.test(f.name));
  if (pcb.length > 2) throw Error('Choose up to two KiCad revisions per review.');
  const art = files.filter((f) => f.format?f.format!=='kicad':!PCB_FILE.test(f.name));
  if (art.length > 32) throw Error('Choose up to 32 fabrication files per review.');
  if (!explicitOrder && pcb.length === 2 && /rev[ _.-]*b\b/i.test(pcb[0].name) && /rev[ _.-]*a\b/i.test(pcb[1].name))
    pcb.reverse();
  return {
    ...(pcb[0] ? { a: pcb[0].id } : {}),
    ...(pcb[1] ? { b: pcb[1].id } : {}),
    ...(art.length ? { art: art.length === 1 ? art[0].id : art.map((f) => f.id) } : {}),
  };
}
