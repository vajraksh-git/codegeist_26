import {kvs} from '@forge/kvs';
import {randomUUID} from 'node:crypto';
import {gzipSync} from 'node:zlib';
import {parseFile,supported} from './pcb/import.mjs';
import {digest,records} from './storage.js';

const MAX_RAW=300_000, MAX_PACK=200_000;
const metaKey=id=>'personal:board:'+id;
const dataKey=id=>'personal:data:'+id;
const accessKey=(account,id)=>'personal:access:'+digest(account)+':'+id;
const grantKey=(id,account)=>'personal:grant:'+id+':'+digest(account);
function account(value){
  if(typeof value!=='string'||!value||value.length>200||!/^[a-zA-Z0-9:_-]+$/.test(value))throw Error('A valid Atlassian account ID is required.');
  return value;
}
function boardId(value){
  if(typeof value!=='string'||!/^[0-9a-f-]{36}$/.test(value))throw Error('Board unavailable.');
  return value;
}
async function authorized(id,actor,ownerOnly=false){
  const meta=await kvs.get(metaKey(boardId(id)));
  if(!meta||(meta.owner!==actor&&(ownerOnly||!(await kvs.get(grantKey(id,actor))))))throw Error('Board unavailable or permission denied.');
  return meta;
}
const publicMeta=(meta,actor)=>({id:meta.id,name:meta.name,format:meta.format,components:meta.components,owner:meta.owner===actor,createdAt:meta.createdAt});
export function personalResolvers(resolver){
  const define=(name,handler)=>resolver.define(name,async({context,payload})=>{
    try{return {data:await handler(account(context?.accountId),payload||{})};}catch(error){return {error:error.message};}
  });
  define('personal-list',async actor=>{
    const entries=await records('personal:access:'+digest(actor)+':'),boards=[];
    for(const entry of entries){try{boards.push(publicMeta(await authorized(entry.id,actor),actor));}catch{/* revoked or missing index */}}
    return {accountId:actor,boards};
  });
  define('personal-save',async(actor,input)=>{
    if(typeof input.name!=='string'||!supported(input.name)||input.name.length>240||/[\\/\x00-\x1f]/.test(input.name))throw Error('Choose a supported PCB or fabrication file.');
    if(typeof input.data!=='string'||input.data.length>MAX_RAW*4/3+4||!/^[A-Za-z0-9+/]+={0,2}$/.test(input.data))throw Error('File exceeds the personal library limit or is invalid.');
    const bytes=Buffer.from(input.data,'base64');
    if(!bytes.length||bytes.length>MAX_RAW)throw Error('Personal files are limited to 300 KB.');
    const board=await parseFile(input.name,bytes),id=randomUUID();
    const sourcePack=gzipSync(JSON.stringify({[board.format==='kicad'?'a':'art']:{name:input.name,data:bytes.toString('base64')}})).toString('base64');
    if(sourcePack.length>MAX_PACK)throw Error('Compressed board exceeds the personal storage limit.');
    const meta={id,owner:actor,name:input.name,format:board.sourceFormat||board.format,components:board.components.length,createdAt:new Date().toISOString()};
    await kvs.transact().set(metaKey(id),meta).set(dataKey(id),{sourcePack}).set(accessKey(actor,id),{id}).execute();
    return publicMeta(meta,actor);
  });
  define('personal-open',async(actor,input)=>{
    const meta=await authorized(input.id,actor), data=await kvs.get(dataKey(meta.id));
    if(!data?.sourcePack)throw Error('Board source unavailable.');
    // Recheck immediately before returning source bytes; grants remain independent of Jira.
    await authorized(meta.id,actor);
    const shares=meta.owner===actor?(await records('personal:grant:'+meta.id+':')).map(row=>row.accountId):[];
    return {...publicMeta(meta,actor),sourcePack:data.sourcePack,shares};
  });
  define('personal-share',async(actor,input)=>{
    const meta=await authorized(input.id,actor,true),recipient=account(input.accountId);
    if(input.confirmed!==true||recipient===actor)throw Error('Confirm sharing with a different Atlassian account.');
    const tx=kvs.transact();
    if(input.revoke===true){tx.delete(grantKey(meta.id,recipient)).delete(accessKey(recipient,meta.id));}
    else tx.set(grantKey(meta.id,recipient),{accountId:recipient}).set(accessKey(recipient,meta.id),{id:meta.id});
    await tx.execute();return {shared:input.revoke!==true};
  });
}
