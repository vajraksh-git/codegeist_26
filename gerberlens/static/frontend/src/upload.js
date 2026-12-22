import { CHUNK_BYTES, validateUpload, uploadSelection } from '../../../src/pcb/uploads.mjs';
function encode(bytes) {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(binary);
}
export async function uploadHardware(files, call, onProgress, formats=[]) {
  if (!files.length) throw Error('Select at least one hardware file.');
  files.forEach(validateUpload);
  uploadSelection(files.map((file,i)=>({name:file.name,format:formats[i]}))); // Check the full batch before writing the first attachment.
  const attached = [];
  for (const [fileIndex,file] of files.entries()) {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
    const meta = {
      name: file.name,
      size: file.size,
      hash: Array.from(digest, (b) => b.toString(16).padStart(2, '0')).join(''),
    };
    const count = Math.ceil(bytes.length / CHUNK_BYTES);
    let next = 0,
      completed = 0,
      failure;
    async function worker() {
      while (!failure && next < count) {
        const index = next++,
          offset = index * CHUNK_BYTES;
        try {
          await call('stage-chunk', {
            ...meta,
            index,
            data: encode(bytes.subarray(offset, offset + CHUNK_BYTES)),
          });
          onProgress('Uploading ' + file.name + ' · ' + Math.round((++completed / count) * 100) + '%');
        } catch (error) {
          failure = error;
        }
      }
    }
    await Promise.all(Array.from({ length: Math.min(4, count) }, worker));
    if (failure) throw failure;
    attached.push({...await call('finish-upload',meta),format:formats[fileIndex]});
  }
  onProgress('Parsing Jira attachments…');
  return call('append-upload', uploadSelection(attached, true));
}
