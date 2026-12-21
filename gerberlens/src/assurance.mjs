import { createHash } from 'node:crypto';
import { adfText } from './pcb/review.mjs';

export const hash = value => createHash('sha256').update(value).digest('hex');
export function revisionId(source) {
  return hash(Buffer.from(source.data, 'base64'));
}
export function releasePolicy(issue) {
  try { return JSON.parse(adfText(issue.fields.description)); } catch { return null; }
}
export function requirement(issue, boardKey) {
  // Only an explicitly board-scoped JSON document can participate in a gate.
  let r;
  try { r = JSON.parse(adfText(issue.fields.description)); } catch { return null; }
  if (typeof r?.ref !== 'string' || typeof r.type !== 'string' || (r.owner != null && typeof r.owner !== 'string')) return null;
  if (r?.schema !== 'gerberlens.contract.v1' || r.board !== boardKey) return null;
  return { id: issue.key, ref: r.ref, type: r.type, expected: r.expected, tolerance: r.tolerance,
    pin: r.pin, owner: r.owner, requirement: issue.fields.summary, version: hash(JSON.stringify([r,issue.fields.summary])) };
}
export function observed(board, r) {
  if (board?.format !== 'kicad') return null;
  if (r.type === 'dimensions' && board.graphics.some(g => g.layer === 'Edge.Cuts')) {
    const [x,y,u,v] = board.bounds;
    return [u-x,v-y];
  }
  const c = board.components.find(c => c.ref === r.ref);
  if (!c) return null;
  if (['placement','mounting'].includes(r.type)) return [c.x,c.y];
  if (r.type === 'sourcing') return c.part || null;
  if (r.type === 'signal') {
    const nets = [...new Set(c.pads.filter(p => p.pin === r.pin).map(p => p.net))];
    return nets.length === 1 && nets[0] ? nets[0] : null;
  }
  return null;
}
