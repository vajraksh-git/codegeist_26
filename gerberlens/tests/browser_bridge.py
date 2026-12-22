bridge = """
const boardEvents=new BroadcastChannel('fixture-forge-events');
window.invocations=[];window.__bridge={callBridge:async(op,args)=>{
  if(op==="invoke")window.invocations.push(args.functionKey);
  const params=new URLSearchParams(location.search);
  const hub=params.has('hub'), card=params.has('card'), issueContext=params.get('issue')||'HW-1';
  const modalBoardKey=params.has('modal')?issueContext:undefined;
  if(op==='getContext') return {extension:{project:{key:'HW',id:'100'},...(hub?{}:{issue:{key:issueContext},
    ...(card?{}:{modal:{workspace:true,importing:params.has('modal'),boardKey:modalBoardKey}})})}};
  if(op==='openModal'){window.fixtureModal=args;return true;}
  if(op==='navigate'){window.fixtureNavigation=args;return true;}
  if(op==='on'){
    const listener=e=>{if(e.data.event===args.event)args.callback(e.data.payload);};
    boardEvents.addEventListener('message',listener);
    return {unsubscribe:()=>boardEvents.removeEventListener('message',listener)};
  }
  if(op==='emit'){boardEvents.postMessage(args);return true;}
  if(op==='isRovoEnabled') return !location.search.includes('without-rovo');
  if(op==='openRovo') {window.rovoLaunch=args;return true;}
  if(op==='invoke') {
    if(args.functionKey==='pin'&&window.failNextComment){window.failNextComment=false;return {error:'Fixture comment persistence failed'};}
    if(args.functionKey==='task'&&window.failNextTask){window.failNextTask=false;return {error:'Fixture task creation failed'};}
    const result=await (await fetch('/invoke',{method:'POST',body:JSON.stringify({...args,hub,issueContext,modalBoardKey})})).json();
    if(args.functionKey==='panel')window.lastPanelWarm=result.data?.geometryUnchanged===true;
    if(args.functionKey==='live' && window.delayNextLive){window.delayNextLive=false; await new Promise(resolve=>window.releaseLive=resolve);}
    return result;
  }
}};
window.pcbPaints=0;
const clearCanvas=CanvasRenderingContext2D.prototype.clearRect;
CanvasRenderingContext2D.prototype.clearRect=function(...args){
  if(this.canvas.hasAttribute('data-camera'))window.pcbPaints++;
  return clearCanvas.apply(this,args);
};
window.violations=[];
document.addEventListener('securitypolicyviolation',e=>window.violations.push([e.violatedDirective,e.blockedURI,e.sourceFile,e.lineNumber,e.columnNumber,e.sample]));
"""
