import React from 'react';
import { invoke, router } from '@forge/bridge';
import { jiraPath } from '../../../src/navigation.mjs';

export const boardChangeEvent = 'gerberlens-board-files-changed';
export async function call(name, input = {}) {
  // Bound abandoned reads without cancelling or retrying a mutation.
  const read = ['panel','file-details','hub','live'].includes(name);
  let timer;
  let response;
  try {
    const request=invoke(name,input);
    response=read?await Promise.race([request,new Promise((_,reject)=>{
      timer=setTimeout(()=>reject(Error('Jira took too long to respond. Try again.')),25000);
    })]):await request;
  } finally {clearTimeout(timer);}
  if (response?.error) throw Object.assign(Error(response.error),{code:response.code,status:response.status});
  if (response.data?.sourcePack) {
    const { openReview } = await import('../../../src/pcb/open-review.mjs');
    return openReview(response.data);
  }
  return response.data;
}
export function Ticket({ id, children }) {
  return (
    <button className="ticket" onClick={() => router.open(jiraPath(id))}>
      {children || id} ↗
    </button>
  );
}
export function friendlyName(name='') {return name.replace(/\.(kicad_pcb|zip|gbr)$/i,'').replace(/[_ -]rev[_ -]*[a-z0-9]+$/i,'');}
export function revisionLabel(name='') {return name.replace(/\.kicad_pcb$/i,'');}
