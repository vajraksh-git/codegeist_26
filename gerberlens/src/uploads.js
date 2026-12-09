import { kvs } from '@forge/kvs';
import { createHash } from 'node:crypto';
import { CHUNK_BYTES, validateUpload } from './pcb/uploads.mjs';
import { attachFiles, filesFor, readAttachment, requirePermission } from './jira.js';

const KVS_PIECE_CHARS = 160 * 1024;
function uploadKey(issue, account, input) {
  validateUpload(input);
  if (!account || !/^[a-f0-9]{64}$/.test(input.hash)) throw Error('Invalid upload identity.');
  const id = createHash('sha256')
    .update(JSON.stringify([account, issue.id, input.name, input.hash]))
    .digest('hex');
  return 'upload:' + id + ':';
}
export async function stageChunk(issue, client, input, context) {
  const prefix = uploadKey(issue, context.accountId, input);
  const { index, data, size } = input;
  const length = Math.min(CHUNK_BYTES, size - index * CHUNK_BYTES);
  if (
    !Number.isSafeInteger(index) ||
    index < 0 ||
    length <= 0 ||
    typeof data !== 'string' ||
    data.length !== 4 * Math.ceil(length / 3) ||
    Buffer.from(data, 'base64').length !== length
  )
    throw Error('Invalid upload chunk. Select the file again.');
  await requirePermission(client, issue.key, ['CREATE_ATTACHMENTS', 'EDIT_ISSUES']);
  // Each bridge request carries 320 KiB of base64. KVS has a smaller 240 KiB value limit.
  const pieces = [data.slice(0, KVS_PIECE_CHARS), data.slice(KVS_PIECE_CHARS)].filter(Boolean);
  await Promise.all(
    pieces.map((part, n) => kvs.set(prefix + index + ':' + n, part, { ttl: { value: 20, unit: 'MINUTES' } })),
  );
  return true;
}
export async function finishUpload(issue, client, input, context) {
  const prefix = uploadKey(issue, context.accountId, input);
  await requirePermission(client, issue.key, ['CREATE_ATTACHMENTS', 'EDIT_ISSUES']);
  const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');
  for (const file of filesFor(issue).filter((f) => f.name === input.name && f.size === input.size)) {
    if (sha(await readAttachment(client, file)) === input.hash) return file;
  }
  const count = Math.ceil(input.size / CHUNK_BYTES);
  const keys = Array.from({ length: count }, (_, i) => {
    const length = Math.min(CHUNK_BYTES, input.size - i * CHUNK_BYTES);
    const pieces = Math.ceil((4 * Math.ceil(length / 3)) / KVS_PIECE_CHARS);
    return Array.from({ length: pieces }, (_, n) => prefix + i + ':' + n);
  }).flat();
  const parts = await Promise.all(keys.map((k) => kvs.get(k)));
  if (parts.some((p) => typeof p !== 'string'))
    throw Error('Upload expired or is incomplete. Select the file again.');
  const bytes = Buffer.concat(parts.map((p) => Buffer.from(p, 'base64')));
  if (bytes.length !== input.size || sha(bytes) !== input.hash)
    throw Error('Upload integrity check failed. Select the file again.');
  const reservation = 'upload-finish:' + sha(JSON.stringify([issue.id, input.name, input.hash]));
  try {
    await kvs.set(reservation, true, { keyPolicy: 'FAIL_IF_EXISTS', ttl: { value: 1, unit: 'MINUTES' } });
  } catch (error) {
    if (await kvs.get(reservation))
      throw Error('This attachment is already being saved. Retry the upload in a moment.');
    throw error;
  }
  let attachment;
  try {
    [attachment] = await attachFiles(client, issue, [{ name: input.name, bytes }]);
    if (!attachment?.id) throw Error('Jira did not confirm the uploaded attachment. Retry in a moment.');
  } catch (error) {
    if (error.definite) await kvs.delete(reservation);
    throw error;
  }
  // Staged chunks expire even when the network drops after Jira accepts an attachment.
  await Promise.allSettled(keys.map((k) => kvs.delete(k)));
  return { id: String(attachment.id), name: attachment.filename, size: attachment.size };
}
