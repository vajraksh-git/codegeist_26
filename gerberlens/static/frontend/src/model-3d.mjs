import * as THREE from 'three';
import {VRMLLoader} from 'three/addons/loaders/VRMLLoader.js';
import {STLLoader} from 'three/addons/loaders/STLLoader.js';

const radians=THREE.MathUtils.degToRad;
const bytes=value=>Uint8Array.from(atob(value),c=>c.charCodeAt(0));
export function parseLocalModel(asset){
  const buffer=bytes(asset.data);
  if(buffer.length>2*1024*1024)throw Error('Model exceeds preview size limit.');
  const manager=new THREE.LoadingManager();
  manager.setURLModifier(()=>{throw Error('External model resources are unsupported.');});
  let object;
  if(['wrl','vrml'].includes(asset.format)){
    const source=new TextDecoder().decode(buffer);
    if(!/^#VRML\s+V2\.0\s+utf8/i.test(source)||/\b(?:Inline|EXTERNPROTO|PROTO|Script|ImageTexture|MovieTexture|PixelTexture|AudioClip|Background|Fog|Viewpoint|DirectionalLight|PointLight|SpotLight|url)\b/i.test(source))
      throw Error('Only self-contained VRML 2.0 geometry is supported.');
    // Bound token-heavy malformed data before entering the third-party parser.
    if((source.match(/\{/g)||[]).length>4000||source.length>2*1024*1024)throw Error('VRML complexity limit exceeded.');
    const definitions=new Map([...source.matchAll(/\bDEF\s+(\S+)\s+([A-Za-z][\w]*)/g)].map(([,name,type])=>[name,type]));
    const uses=[...source.matchAll(/\bUSE\s+(\S+)/g)];
    // Material/coordinate reuse is common in KiCad exports. Recursive scene-node
    // cloning can multiply geometry exponentially, so this preview accepts only
    // leaf-data and appearance reuse.
    if(uses.length>1000||uses.some(([,name])=>!['Material','Appearance','Coordinate','Normal','Color','TextureCoordinate','IndexedFaceSet'].includes(definitions.get(name))))
      throw Error('VRML scene-node reuse or complexity is unsupported.');
    object=new VRMLLoader(manager).parse(source,'');
  }else if(asset.format==='stl'){
    if(buffer.length>=84){
      const count=new DataView(buffer.buffer).getUint32(80,true);
      if(84+count*50===buffer.length&&count>100000)throw Error('STL triangle limit exceeded.');
      if(84+count*50!==buffer.length&&!/^solid\b/i.test(new TextDecoder().decode(buffer.slice(0,32))))throw Error('Invalid STL data.');
    }
    const geometry=new STLLoader(manager).parse(buffer.buffer);
    object=new THREE.Group();
    object.add(new THREE.Mesh(geometry,new THREE.MeshStandardMaterial({color:0x9d9b95,roughness:.53,metalness:.12})));
  }else throw Error('Unsupported model format.');
  let vertices=0,meshes=0;
  object.traverse(child=>{
    if(!child.isMesh)return;
    meshes++;
    const positions=child.geometry?.attributes?.position;
    vertices+=positions?.count||0;
    if(!positions||!Array.from(positions.array).every(Number.isFinite))throw Error('Invalid model vertices.');
  });
  if(!meshes||vertices>300000||meshes>1000)throw Error('Model contains no supported mesh or exceeds complexity limits.');
  const box=new THREE.Box3().setFromObject(object);
  if(box.isEmpty()||!Number.isFinite(box.getSize(new THREE.Vector3()).length())||box.getSize(new THREE.Vector3()).length()>10000)throw Error('Invalid or excessively large model geometry.');
  return {object,unitScale:asset.format==='stl'?1:2.54,vertices};
}

// KiCad applies local scale, negative model rotations X/Y/Z, then footprint
// orientation; an underside footprint adds a 180-degree rotation around X.
export function componentModelTransform(component,model,thickness,unitScale){
  const bottom=component.layer==='B.Cu';
  const footprint=new THREE.Matrix4().makeTranslation(component.x,-component.y,bottom?0:thickness);
  footprint.multiply(new THREE.Matrix4().makeRotationZ(radians(component.rotation||0)));
  if(bottom)footprint.multiply(new THREE.Matrix4().makeRotationX(Math.PI));
  footprint.multiply(new THREE.Matrix4().makeTranslation(...model.offset));
  const [x,y,z]=model.rotation.map(v=>-radians(v));
  footprint.multiply(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(x,y,z,'ZYX')));
  footprint.multiply(new THREE.Matrix4().makeScale(...model.scale.map(v=>v*unitScale)));
  return footprint;
}

export function disposeObject(root){
  const geometries=new Set(),materials=new Set(),textures=new Set();
  root.traverse(o=>{
    if(o.geometry)geometries.add(o.geometry);
    for(const m of [o.material||[]].flat()){
      materials.add(m);
      for(const v of Object.values(m))if(v?.isTexture)textures.add(v);
    }
  });
  for(const t of textures)t.dispose();
  for(const m of materials)m.dispose();
  for(const g of geometries)g.dispose();
}

export function addComponentModels(root,board,thickness){
  const cache=new Map(),statuses=[],models=[];let modelVertices=0;
  const assets=new Map((board.modelAssets||[]).map(a=>[a.path,a]));
  for(const part of board.components){
    let count=0;
    for(const reference of part.models||[]){
      if(reference.status!=='resolved'||!reference.assetPath||!assets.has(reference.assetPath)){
        const path=reference.path||'Model';
        const status=reference.status||(/\.(wrl|vrml|stl)$/i.test(path)?'missing':'unsupported');
        statuses.push({ref:part.ref,path:path.split(/[\\/]/).at(-1),status});
        continue;
      }
      try{
        if(!cache.has(reference.assetPath))cache.set(reference.assetPath,parseLocalModel(assets.get(reference.assetPath)));
        const parsed=cache.get(reference.assetPath);
        if(modelVertices+parsed.vertices>2000000)throw Error('Scene complexity limit exceeded.');
        modelVertices+=parsed.vertices;
        const clone=parsed.object.clone(true),instance=new THREE.Group();
        instance.matrix.copy(componentModelTransform(part,reference,thickness,parsed.unitScale));
        instance.matrixAutoUpdate=false;
        clone.traverse(o=>{
          if(!o.isMesh)return;
          o.userData.ref=part.ref;
          o.material=Array.isArray(o.material)?o.material.map(m=>m.clone()):o.material.clone();
          for(const m of [o.material].flat())if(m.emissive)m.userData.originalEmissive=m.emissive.clone();
          models.push(o);
        });
        instance.add(clone);root.add(instance);count++;
      }catch(error){statuses.push({ref:part.ref,path:reference.assetPath.split('/').at(-1),status:error.message});}
    }
    if(!part.models?.length)statuses.push({ref:part.ref,path:'',status:'no model reference'});
    if(count)statuses.push({ref:part.ref,status:'loaded',count});
  }
  // Shared geometries are owned by the root's instances. Unused parsed geometries
  // (e.g. after the scene budget is exhausted) are still disposed.
  const used=new Set(models.map(m=>m.geometry));
  for(const parsed of cache.values())parsed.object.traverse(o=>{if(o.geometry&&!used.has(o.geometry))o.geometry.dispose();if(o.material)for(const m of [o.material].flat())m.dispose();});
  return {statuses,models};
}
