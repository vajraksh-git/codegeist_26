import { createHash } from 'node:crypto';
import { diffBoards, adfText } from './pcb/review.mjs';

export const hash = value => createHash('sha256').update(value).digest('hex');
export function revisionId(source) {
  return hash(Buffer.from(source.data, 'base64'));
}
const types = ['placement', 'mounting', 'dimensions', 'signal', 'sourcing'];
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
function compare(r, actual) {
  if (actual === null || !types.includes(r.type)) return null;
  if (!Array.isArray(actual)) return typeof r.expected === 'string' && r.expected.trim() ? r.expected === actual : null;
  if (!Array.isArray(r.expected) || r.expected.length !== 2 || !r.expected.every(Number.isFinite) ||
      !Number.isFinite(r.tolerance) || r.tolerance < 0) return null;
  const delta = actual.map((v,i) => v-r.expected[i]);
  return (r.type === 'dimensions' ? Math.max(...delta.map(Math.abs)) : Math.hypot(...delta)) <= r.tolerance + 1e-9;
}
// Legacy assessment algorithm retained for historical test/reference; no application resolver or action calls it.
export function assess({boardKey, boards, ids, contracts, evidence, policy = null}) {
  const target = boards.b || boards.a || boards.art;
  const current = ids.b || ids.a || ids.art;
  const changes = diffBoards(boards.a, boards.b, true).map(change => ({...change, from:ids.a,to:ids.b,
    id: hash(JSON.stringify([boardKey,ids.a,ids.b,change])), source:'KiCad'}));
  const findings = contracts.map(r => {
    const before = observed(boards.a, r), after = observed(target, r), compliant = compare(r, after);
    const records = evidence.filter(e => e.contract === r.id && e.version === r.version);
    const currentRecord = records.find(e => e.revision === current);
    const previous = records.find(e => ids.a !== current && e.revision === ids.a);
    const same = before !== null && JSON.stringify(before) === JSON.stringify(after);
    let status = 'Insufficient evidence';
    if (compliant === false) status = 'Confirmed conflict';
    else if (compliant && currentRecord) status = 'Verified';
    else if (compliant && previous) status = same ? 'Unaffected' : 'Revalidation required';
    return {contract:r,before,after,currentRecord,previous,status,
      stale: Boolean(previous && !same && !currentRecord),
      next: status === 'Confirmed conflict' ? 'Resolve the requirement violation.' :
        status === 'Revalidation required' ? 'Repeat verification for this revision.' :
        status === 'Insufficient evidence' ? 'Supply the missing requirement, measurement or verification.' : 'Review applicability at release sign-off.'};
  });
  const uncovered = changes.filter(c => !contracts.some(r => r.ref === c.ref && (
    (['placement','mounting'].includes(r.type) && c.field.startsWith('Position')) ||
    (r.type === 'signal' && c.field === 'Pin ' + r.pin) || (r.type === 'sourcing' && c.field === 'part'))));
  // Visibility-filtered Jira discovery cannot establish that all release requirements were reviewed.
  const complete = policy?.schema === 'gerberlens.release-policy.v1' && policy.revision === current &&
    Array.isArray(policy.requirements) && policy.requirements.length > 0 &&
    policy.requirements.every(id=>contracts.some(r=>r.id === id)) &&
    uncovered.length === 0 && findings.every(f=>['Verified','Unaffected'].includes(f.status));
  const state = findings.some(f=>f.status === 'Confirmed conflict') ? 'Blocked' :
    findings.some(f=>f.stale) ? 'Review required' : complete ? 'Ready for human approval' : 'Insufficient evidence';
  return {schemaVersion:1,boardKey,current,baseline:ids.b ? ids.a : null,changes,findings,uncovered,state,
    reason:state === 'Blocked' ? 'A measured interface violates a linked requirement.' :
    state === 'Review required' ? 'Earlier verification applies to a changed interface.' :
    complete ? 'Required interfaces have applicable evidence. A human must authorize release.' : 'Complete release-policy coverage has not been established.',contextSource:'Caller-visible Jira REST',graphSource:null};
}
