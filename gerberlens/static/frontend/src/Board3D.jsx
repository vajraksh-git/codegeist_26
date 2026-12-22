import React,{useEffect,useRef,useState} from 'react';
import * as THREE from 'three';
import {TrackballControls} from 'three/addons/controls/TrackballControls.js';
import {makeBoardScene,addPadPicking} from './board-3d-geometry.mjs';
import {addComponentModels,disposeObject} from './model-3d.mjs';

const ISO=new THREE.Vector3(1,-1,1.15).normalize();
const highlight=new THREE.Color(0xcb7900);

function fitCamera(runtime,direction){
  const {camera,controls,center,radius}=runtime;
  const vertical=THREE.MathUtils.degToRad(camera.fov)/2;
  const horizontal=Math.atan(Math.tan(vertical)*camera.aspect);
  const distance=radius/Math.sin(Math.min(vertical,horizontal))*1.08;
  camera.position.copy(center).addScaledVector(direction.clone().normalize(),distance);
  controls.target.copy(center);
  camera.near=Math.max(.001,distance/1000);camera.far=Math.max(1000,distance+radius*100);camera.updateProjectionMatrix();
  controls.minDistance=Math.max(.02,radius*.12);controls.maxDistance=Math.max(10,distance*20);
  controls.update();
}
function applyView(runtime,mode){
  if(!runtime)return;
  if(mode==='top'){runtime.camera.up.set(0,1,0);fitCamera(runtime,new THREE.Vector3(0,0,1));}
  else if(mode==='bottom'){runtime.camera.up.set(0,1,0);fitCamera(runtime,new THREE.Vector3(0,0,-1));}
  else if(mode==='iso'){runtime.camera.up.set(0,0,1);fitCamera(runtime,ISO);}
  else fitCamera(runtime,runtime.camera.position.clone().sub(runtime.controls.target));
}
export default function Board3D({board,selected,onSelect}){
  const wrapper=useRef(null),stage=useRef(null),canvas=useRef(null),runtime=useRef(null),select=useRef(onSelect);
  select.current=onSelect;
  const [info,setInfo]=useState(null),[error,setError]=useState(''),[full,setFull]=useState(false),[fallback,setFallback]=useState(false);
  useEffect(()=>{
    let renderer,controls,scene,frame,resize,down=null;
    const el=canvas.current,host=stage.current;
    setError('');setInfo(null);
    try{
      renderer=new THREE.WebGLRenderer({canvas:el,antialias:true,alpha:false,powerPreference:'high-performance'});
      renderer.setPixelRatio(Math.min(window.devicePixelRatio||1,2));
      renderer.setClearColor(0x111a24,1);
      renderer.outputColorSpace=THREE.SRGBColorSpace;
      scene=new THREE.Scene();
      scene.add(new THREE.HemisphereLight(0xf6f8ff,0x526273,2.0));
      const key=new THREE.DirectionalLight(0xffffff,2.5);key.position.set(50,-80,100);scene.add(key);
      const fill=new THREE.DirectionalLight(0xc9e1ff,1.2);fill.position.set(-60,40,-80);scene.add(fill);
      const source=makeBoardScene(board);
      scene.add(source.group);
      const parts=addComponentModels(source.group,board,source.thickness);
      const pads=addPadPicking(source.group,board,source.thickness);
      const box=new THREE.Box3().setFromObject(source.group),sphere=box.getBoundingSphere(new THREE.Sphere());
      const center=sphere.center,radius=Math.max(sphere.radius,1);
      const camera=new THREE.PerspectiveCamera(42,1,.01,5000);
      controls=new TrackballControls(camera,el);
      controls.rotateSpeed=3;controls.zoomSpeed=1.3;controls.panSpeed=.65;controls.staticMoving=true;
      let dirty=true;
      const state={renderer,controls,camera,center,radius,scene,source,parts,pads,markDirty:()=>{dirty=true;}};
      runtime.current=state;
      const reportOrientation=()=>{dirty=true;el.dataset.cameraPosition=camera.position.clone().sub(controls.target).toArray().map(v=>v.toFixed(5)).join(',');el.dataset.cameraQuaternion=camera.quaternion.toArray().map(v=>v.toFixed(5)).join(',');};
      controls.addEventListener('change',reportOrientation);
      function measure(){
        const width=host.clientWidth,height=host.clientHeight;
        if(!width||!height)return;
        renderer.setSize(width,height,false);dirty=true;camera.aspect=width/height;
        camera.updateProjectionMatrix();controls.handleResize();
        applyView(state,state.ready?'fit':'iso');state.ready=true;
      }
      resize=new ResizeObserver(measure);resize.observe(host);measure();reportOrientation();
      const ray=new THREE.Raycaster(),pointer=new THREE.Vector2();
      const pointerDown=e=>{if(e.button===0)down={x:e.clientX,y:e.clientY};};
      const pointerUp=e=>{
        const start=down;down=null;
        if(!start||Math.hypot(e.clientX-start.x,e.clientY-start.y)>4)return;
        const rect=el.getBoundingClientRect();
        pointer.set((e.clientX-rect.left)/rect.width*2-1,-(e.clientY-rect.top)/rect.height*2+1);
        camera.updateMatrixWorld(true);scene.updateMatrixWorld(true);
        ray.setFromCamera(pointer,camera);
        // Board surfaces participate in occlusion, so a back-side pad cannot be
        // selected through an opaque substrate.
        const hit=ray.intersectObjects([...parts.models,...pads.picks,...source.surfaces],false)[0];
        el.dataset.lastHit=hit?.object.userData.ref||(hit?'substrate':'none');
        if(hit?.object.userData.ref)select.current?.(hit.object.userData.ref);
      };
      el.addEventListener('pointerdown',pointerDown);el.addEventListener('pointerup',pointerUp);
      state.removeEvents=()=>{el.removeEventListener('pointerdown',pointerDown);el.removeEventListener('pointerup',pointerUp);};
      function animate(){frame=requestAnimationFrame(animate);controls.update();if(dirty){renderer.render(scene,camera);dirty=false;}}
      animate();
      const loaded=new Set(parts.statuses.filter(s=>s.status==='loaded').map(s=>s.ref));
      setInfo({loaded:loaded.size,total:board.components.length,statuses:parts.statuses.filter(s=>s.status!=='loaded'),warnings:source.warnings,drills:source.drillCount,outlines:source.outlineCount});
    }catch(e){setError('3D scene unavailable: '+e.message);runtime.current=null;}
    return()=>{
      cancelAnimationFrame(frame);resize?.disconnect();runtime.current?.removeEvents?.();controls?.dispose();if(scene)disposeObject(scene);renderer?.dispose();runtime.current=null;
    };
  },[board]);
  useEffect(()=>{
    const state=runtime.current;if(!state)return;
    state.markDirty();
    for(const line of state.pads.outlines)line.visible=line.userData.ref===selected;
    for(const mesh of state.parts.models)for(const m of [mesh.material].flat()){
      if(m.emissive){m.emissive.copy(mesh.userData.ref===selected?highlight:m.userData.originalEmissive||new THREE.Color(0));m.emissiveIntensity=mesh.userData.ref===selected ? .6 : 1;}
    }
  },[selected,info]);
  useEffect(()=>{
    const changed=()=>setFull(document.fullscreenElement===wrapper.current);
    const key=e=>{if(e.key==='Escape')setFallback(false);};
    document.addEventListener('fullscreenchange',changed);document.addEventListener('keydown',key);
    return()=>{document.removeEventListener('fullscreenchange',changed);document.removeEventListener('keydown',key);};
  },[]);
  async function fullscreen(){
    if(document.fullscreenElement===wrapper.current){await document.exitFullscreen();return;}
    if(fallback){setFallback(false);return;}
    try{await wrapper.current.requestFullscreen();}catch{setFallback(true);}
  }
  const zoom=factor=>{
    const state=runtime.current;if(!state)return;
    const delta=state.camera.position.clone().sub(state.controls.target);
    delta.setLength(THREE.MathUtils.clamp(delta.length()*factor,state.controls.minDistance,state.controls.maxDistance));
    state.camera.position.copy(state.controls.target).add(delta);state.controls.update();
  };
  return <div ref={wrapper} className={'board-shell cad-shell'+(fallback?' maximized':'')}>
    <div className="viewer-controls" role="group" aria-label="3D view controls">
      <button onClick={()=>applyView(runtime.current,'top')}>Top</button>
      <button onClick={()=>applyView(runtime.current,'bottom')}>Bottom</button>
      <button onClick={()=>applyView(runtime.current,'iso')}>Isometric</button>
      <button onClick={()=>applyView(runtime.current,'fit')}>Fit</button>
      <button onClick={()=>applyView(runtime.current,'iso')}>Reset</button>
      <button onClick={()=>zoom(.8)} aria-label="3D zoom in">+</button>
      <button onClick={()=>zoom(1.25)} aria-label="3D zoom out">−</button>
      <button onClick={fullscreen} aria-label={full||fallback?'Exit 3D fullscreen':'3D fullscreen'}>{full||fallback?'Exit full':'Fullscreen'}</button>
    </div>
    <div ref={stage} className="stage cad-stage"><canvas ref={canvas} aria-label="Interactive 3D PCB" data-ready={!!info} data-models={info?.loaded??0} data-drills={info?.drills??0} data-selected-ref={selected||''}/>
      {error&&<p className="cad-error notice error" role="alert">{error}</p>}
    </div>
    {info&&<div className="viewer-status cad-status"><span>Drag to rotate · Middle drag or wheel zoom · Right drag pan</span><span>Thickness {board.thickness==null?'unknown':board.thickness+' mm'} · {info.drills} drilled holes</span>
      {info.total>0&&<details className="model-status"><summary>{info.loaded}/{info.total} components with local models{info.loaded===0?' · Bare PCB':''}</summary>
        {info.statuses.length>0&&<div className="model-issues">{info.statuses.slice(0,200).map((s,i)=><p key={i}>{s.ref}{s.path?' · '+s.path:''} · {s.status}</p>)}{info.statuses.length>200&&<p>Additional components omitted from this list.</p>}</div>}
      </details>}
      {info.warnings.length>0&&<details className="model-status"><summary>Geometry notes ({info.warnings.length})</summary>{info.warnings.map((w,i)=><p key={i}>{w}</p>)}</details>}
    </div>}
  </div>;
}
