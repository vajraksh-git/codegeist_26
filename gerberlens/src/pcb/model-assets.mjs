export const MODEL_FORMATS=/\.(wrl|vrml|stl)$/i;
const safeArchivePath=value=>typeof value==='string'&&value.length<=512&&!value.includes('\\')&&!value.startsWith('/')&&!/^[A-Za-z]:/.test(value)&&!value.split('/').some(p=>p==='..'||p==='.');
export function normalizeModelPath(value){
  const parts=[];
  for(const part of value.split('/')){
    if(!part||part==='.')continue;
    if(part==='..'){if(!parts.length)return null;parts.pop();}
    else parts.push(part);
  }
  return parts.join('/');
}
export function resolveModelReference(path,pcbPath,assetPaths){
  if(typeof path!=='string'||!path.trim())return {status:'missing'};
  if(!MODEL_FORMATS.test(path))return {status:'unsupported'};
  const portable=path.replaceAll('\\','/');
  if(/^(?:[A-Za-z]:|\/|[a-z]+:\/\/)/i.test(portable))return {status:'external'};
  const variable=portable.match(/^\$\{([^}]+)\}\/(.+)$/);
  if(variable&&!/^(KIPRJMOD|KISYS3DMOD|KICAD\d+_3DMODEL_DIR)$/.test(variable[1]))return {status:'unsupported'};
  const suffix=variable?variable[2]:portable;
  const root=pcbPath.split('/').slice(0,-1).join('/');
  const relative=normalizeModelPath(root?root+'/'+suffix:suffix);
  if(relative&&assetPaths.includes(relative))return {status:'resolved',assetPath:relative};
  // Standard library variables may point to a directory packaged under a different
  // local prefix. Require a unique whole-path suffix match; never guess by basename.
  if(variable&&variable[1]!=='KIPRJMOD'&&safeArchivePath(suffix)){
    const matches=assetPaths.filter(p=>p===suffix||p.endsWith('/'+suffix));
    if(matches.length===1)return {status:'resolved',assetPath:matches[0]};
    if(matches.length>1)return {status:'ambiguous'};
  }
  return {status:'missing'};
}

export function encodeAsset(bytes){
  let binary='';
  for(let i=0;i<bytes.length;i+=8192)binary+=String.fromCharCode(...bytes.subarray(i,i+8192));
  return btoa(binary);
}
