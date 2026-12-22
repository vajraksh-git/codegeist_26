import {parseSExpression,parseKiCad} from './kicad.mjs';
const child=(node,tag)=>node?.find(item=>Array.isArray(item)&&item[0]===tag);
const children=(node,tag)=>(node||[]).filter(item=>Array.isArray(item)&&item[0]===tag);
const number=n=>{const v=Number(n);if(!Number.isFinite(v)||Math.abs(v)>10000000)throw Error('Invalid drawing coordinate.');return v;};
const pt=node=>[number(node?.[1]),number(node?.[2])];
const prop=(node,name)=>children(node,'property').find(p=>p[1]===name)?.[2]||'';
const line=(points)=>({type:'line',points});
function symbolGraphics(root,unit=1){
  const output=[];
  for(const node of root.filter(Array.isArray)){
    if(node[0]==='symbol'){
      const match=node[1].match(/_(\d+)_(\d+)$/);
      if(!match||((Number(match[1])===0||Number(match[1])===unit)&&Number(match[2])<=1))output.push(...symbolGraphics(node,unit));
    }else if(node[0]==='polyline')output.push(line(children(child(node,'pts'),'xy').map(pt)));
    else if(node[0]==='rectangle'){
      const [x,y]=pt(child(node,'start')),[u,v]=pt(child(node,'end'));output.push(line([[x,y],[u,y],[u,v],[x,v],[x,y]]));
    }else if(node[0]==='circle'){
      const [x,y]=pt(child(node,'center')),r=number(child(node,'radius')?.[1]);output.push({type:'circle',point:[x,y],r});
    }else if(node[0]==='arc'){
      // Render the actual three-point arc using its circumcircle.
      const a=pt(child(node,'start')),m=pt(child(node,'mid')),b=pt(child(node,'end'));
      const d=2*(a[0]*(m[1]-b[1])+m[0]*(b[1]-a[1])+b[0]*(a[1]-m[1]));
      if(Math.abs(d)<1e-9){output.push(line([a,m,b]));continue;}
      const square=p=>p[0]*p[0]+p[1]*p[1],cx=(square(a)*(m[1]-b[1])+square(m)*(b[1]-a[1])+square(b)*(a[1]-m[1]))/d,
        cy=(square(a)*(b[0]-m[0])+square(m)*(a[0]-b[0])+square(b)*(m[0]-a[0]))/d;
      const angle=p=>Math.atan2(p[1]-cy,p[0]-cx),start=angle(a),positive=n=>(n+2*Math.PI)%(2*Math.PI),sweep=positive(angle(m)-start)<=positive(angle(b)-start)?positive(angle(b)-start):positive(angle(b)-start)-2*Math.PI,r=Math.hypot(a[0]-cx,a[1]-cy);
      output.push(line(Array.from({length:33},(_,i)=>[cx+r*Math.cos(start+sweep*i/32),cy+r*Math.sin(start+sweep*i/32)])));
    }else if(node[0]==='pin'){
      const at=child(node,'at'),[x,y]=pt(at),angle=number(at[3]||0)*Math.PI/180,length=number(child(node,'length')?.[1]);
      output.push(line([[x,y],[x+Math.cos(angle)*length,y+Math.sin(angle)*length]]));
      output.push({type:'text',point:[x,y],text:child(node,'number')?.[1]||''});
    }
  }
  return output;
}
function applyGraphic(g,transform,scale=1){
  return g.type==='line'?{...g,points:g.points.map(transform)}:{...g,point:transform(g.point),...(g.type==='circle'?{r:g.r*scale}:{})};
}
function modern(source,name){
  const root=parseSExpression(source,'kicad_sch'),libs=new Map(children(child(root,'lib_symbols'),'symbol').map(s=>[s[1],s]));
  const geometry=[],parts=[],sheets=[];
  for(const node of root.filter(Array.isArray)){
    if(['wire','bus'].includes(node[0]))geometry.push({...line(children(child(node,'pts'),'xy').map(pt)),bus:node[0]==='bus'});
    else if(node[0]==='junction')geometry.push({type:'circle',point:pt(child(node,'at')),r:.35});
    else if(['label','global_label','hierarchical_label','text'].includes(node[0]))geometry.push({type:'text',point:pt(child(node,'at')),text:node[1]});
    else if(node[0]==='symbol'){
      const at=child(node,'at'),[x,y]=pt(at),angle=number(at[3]||0)*Math.PI/180,lib=libs.get(child(node,'lib_id')?.[1]),unit=number(child(node,'unit')?.[1]||1),mirror=child(node,'mirror')?.[1];
      const transform=([a,b])=>{if(mirror==='x')b=-b;if(mirror==='y')a=-a;return [x+a*Math.cos(angle)-b*Math.sin(angle),y-a*Math.sin(angle)-b*Math.cos(angle)];};
      parts.push({ref:prop(node,'Reference'),value:prop(node,'Value'),point:[x,y],graphics:lib?symbolGraphics(lib,unit).map(g=>applyGraphic(g,transform)):[],resolved:!!lib});
    }else if(node[0]==='sheet'){
      const [x,y]=pt(child(node,'at')),[w,h]=pt(child(node,'size'));
      geometry.push(line([[x,y],[x+w,y],[x+w,y+h],[x,y+h],[x,y]]));sheets.push(prop(node,'Sheetfile')||prop(node,'Sheet file'));
      geometry.push({type:'text',point:[x,y],text:prop(node,'Sheetname')||prop(node,'Sheet name')});
    }
  }
  return {kind:'schematic',name,geometry,parts,sheets};
}
function legacy(source,name){
  if(!/^EESchema Schematic File Version/m.test(source))throw Error('Invalid legacy KiCad schematic.');
  const lines=source.split(/\r?\n/),geometry=[],parts=[],sheets=[];
  for(let i=0;i<lines.length;i++){
    if(/^Wire (Wire|Bus) Line/.test(lines[i])){
      const n=lines[++i].trim().split(/\s+/).map(number);if(n.length===4)geometry.push(line([[n[0]*.0254,n[1]*.0254],[n[2]*.0254,n[3]*.0254]]));
    }else if(/^Connection ~/.test(lines[i])){const [, ,x,y]=lines[i].split(/\s+/);geometry.push({type:'circle',point:[number(x)*.0254,number(y)*.0254],r:.35});}
    else if(lines[i]==='$Comp'){
      const start=i;while(i<lines.length&&lines[i]!=='$EndComp')i++;
      if(i===lines.length)throw Error('Incomplete legacy component.');
      const block=lines.slice(start,i).join('\n'),p=block.match(/^P ([-\d]+) ([-\d]+)/m),ref=block.match(/^L \S+ (\S+)/m)?.[1]||'',value=block.match(/^F 1 "([^"]*)"/m)?.[1]||'';
      if(p)parts.push({ref,value,point:[number(p[1])*.0254,number(p[2])*.0254],graphics:[],resolved:false});
    }else if(/^Text (Label|GLabel|HLabel)/.test(lines[i])){const a=lines[i].split(/\s+/);geometry.push({type:'text',point:[number(a[2])*.0254,number(a[3])*.0254],text:lines[++i]||''});}
    else if(/^F1 "/.test(lines[i]))sheets.push(lines[i].split('"')[1]);
  }
  return {kind:'schematic',name,geometry,parts,sheets};
}
const serialize=node=>Array.isArray(node)?'('+node.map(serialize).join(' ')+')':JSON.stringify(node);
export function parseKiCadDocument(name,source){
  if(source.length>8*1024*1024)throw Error('Local design document exceeds 8 MiB.');
  source=source.replace(/^\uFEFF/,'');
  if(/\.kicad_sch$/i.test(name))return modern(source,name);
  if(/\.sch$/i.test(name))return legacy(source,name);
  if(/\.kicad_sym$/i.test(name)){
    const root=parseSExpression(source,'kicad_symbol_lib');
    return {kind:'symbols',name,symbols:children(root,'symbol').map(s=>({name:s[1],graphics:symbolGraphics(s)}))};
  }
  if(/\.kicad_mod$/i.test(name)){
    const footprint=parseSExpression(source);
    if(!['footprint','module'].includes(footprint[0]))throw Error('Expected a KiCad footprint.');
    if(!child(footprint,'at'))footprint.push(['at','0','0']);
    if(!prop(footprint,'Reference')&&!children(footprint,'fp_text').some(n=>n[1]==='reference'))footprint.push(['property','Reference','REF**']);
    return {kind:'footprint',name,board:parseKiCad(serialize(['kicad_pcb',footprint]),name)};
  }
  if(/\.kicad_pro$/i.test(name)){
    const project=JSON.parse(source);
    if(!project||typeof project!=='object'||Array.isArray(project))throw Error('Invalid KiCad project data.');
    return {kind:'project',name,sections:Object.keys(project).sort(),netclasses:(project.net_settings?.classes||[]).map(c=>({name:c.name,clearance:c.clearance,trackWidth:c.track_width})),version:project.meta?.version??null};
  }
  throw Error('Unsupported KiCad document.');
}
