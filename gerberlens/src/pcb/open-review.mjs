import { gunzipSync } from 'fflate';
import { parseFile, combineArtwork } from './import.mjs';
import { diffBoards } from './review.mjs';

const bytes = (encoded) => Uint8Array.from(atob(encoded), (c) => c.charCodeAt(0));

// The panel receives the original Jira files in a compact bundle. The canvas and
// the agent therefore interpret the same attachment bytes with the same parser.
export async function openReview({ sourcePack, ...panel }) {
  const sources = JSON.parse(new TextDecoder().decode(gunzipSync(bytes(sourcePack))));
  const boards = {};
  for (const [slot, source] of Object.entries(sources)) {
    const parts = [];
    for (const file of [source].flat()) parts.push(await parseFile(file.name, bytes(file.data)));
    boards[slot] = slot === 'art' ? combineArtwork(parts) : parts[0];
  }
  return { ...panel, boards, diff: diffBoards(boards.a, boards.b, true) };
}
