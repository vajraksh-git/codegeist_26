import React, { useEffect, useMemo, useRef, useState } from 'react';
import { componentCategory } from './component-category.mjs';
import { drawGerber } from './gerber';
import { artworkId, artworkKind, availableLayers, isVisible as visible, orderedLayers, layerAppearance } from './viewer-layers.mjs';
import { cameraFor, toWorld, toScreen, zoomAt, sourcePoint, measurement, displayLength, transformPoint, identityAlignment } from './viewer-geometry.mjs';
import { paintKiCadLayer, snapCandidates, snapPoint } from './pcb-geometry.mjs';
import { downloadBlob } from './viewer-export.mjs';
const maskColors = { Green: '#14532d' };
const diffColors = { added: '#22c55e', modified: '#f59e0b', moved: '#38bdf8', removed: '#ef4444' };
const Icon = ({ path }) => (
  <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {path}
  </svg>
);
const icons = {
  measure: <><path d="M2 11l9-9 3 3-9 9H2v-3z" /><path d="M6 7l1.5 1.5M8.5 4.5L10 6" /></>,
  layers: <><path d="M8 2L2 5.5 8 9l6-3.5L8 2z" /><path d="M2 8.5L8 12l6-3.5M2 11.5L8 15l6-3.5" /></>,
  reset: <><path d="M3 8a5 5 0 1 0 1.5-3.6L3 6" /><path d="M3 2.5V6h3.5" /></>,
  fullscreen: <path d="M2 6V2h4M10 2h4v4M14 10v4h-4M6 14H2v-4" />,
  exitFullscreen: <path d="M6 2v4H2M10 2v4h4M14 10h-4v4M2 10h4v4" />,
  save: <><path d="M8 2v8M5 7l3 3 3-3" /><path d="M2.5 11.5v1.5a1 1 0 0 0 1 1h9a1 1 0 0 0 1-1v-1.5" /></>,
  fit: <path d="M2.5 5.5V3a.5.5 0 0 1 .5-.5h2.5M10.5 2.5H13a.5.5 0 0 1 .5.5v2.5M13.5 10.5V13a.5.5 0 0 1-.5.5h-2.5M5.5 13.5H3a.5.5 0 0 1-.5-.5v-2.5" />,
};
function uprightText(ctx, text, x, y, bottom) {
  ctx.save(); ctx.translate(x, y); if (bottom) ctx.scale(-1, 1); ctx.fillText(text, 0, 0); ctx.restore();
}
function stroke(ctx, points) {
  ctx.beginPath();
  points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
}
function extent(c) {
  let x0 = c.x - 0.8,
    y0 = c.y - 0.8,
    x1 = c.x + 0.8,
    y1 = c.y + 0.8;
  for (const p of c.pads) {
    const rad = p.angle * Math.PI / 180;
    const rx = Math.abs(Math.cos(rad)) * p.w / 2 + Math.abs(Math.sin(rad)) * p.h / 2;
    const ry = Math.abs(Math.sin(rad)) * p.w / 2 + Math.abs(Math.cos(rad)) * p.h / 2;
    x0 = Math.min(x0, p.x - rx); x1 = Math.max(x1, p.x + rx);
    y0 = Math.min(y0, p.y - ry); y1 = Math.max(y1, p.y + ry);
  }
  return [x0, y0, x1, y1];
}
const contours = new WeakMap();
function substrate(ctx, b, mask) {
  ctx.fillStyle = maskColors[mask];
  if (contours.has(b)) {
    ctx.fill(contours.get(b), 'evenodd');
    return;
  }
  const edges = b.graphics.filter((g) => g.layer === 'Edge.Cuts').map((g) => g.points);
  // Join unordered KiCad edge primitives into closed contours, including routed cutouts.
  const key = (p) => p.map((x) => Math.round(x * 10000)).join(',');
  const index = new Map();
  edges.forEach((pts, i) => {
    for (const p of [pts[0], pts.at(-1)]) {
      const k = key(p);
      if (!index.has(k)) index.set(k, []);
      index.get(k).push(i);
    }
  });
  const used = new Set(),
    path = new Path2D();
  let closed = 0;
  for (let i = 0; i < edges.length; i++) {
    if (used.has(i)) continue;
    let chain = edges[i].slice();
    used.add(i);
    while (key(chain[0]) !== key(chain.at(-1))) {
      const k = key(chain.at(-1)),
        next = index.get(k)?.find((n) => !used.has(n));
      if (next === undefined) break;
      used.add(next);
      const pts = edges[next];
      chain = chain.concat((key(pts[0]) === k ? pts : pts.slice().reverse()).slice(1));
    }
    if (chain.length > 2 && key(chain[0]) === key(chain.at(-1))) {
      chain.forEach(([x, y], j) => (j ? path.lineTo(x, y) : path.moveTo(x, y)));
      path.closePath();
      closed++;
    }
  }
  contours.set(b, path);
  if (closed) ctx.fill(path, 'evenodd');
}
function artwork(ctx,board,props,scale,opacity=1) {
  const layers=orderedLayers(availableLayers(board,null,props.layerOverrides),props.appearance);
  for(const layer of layers) {
    if(!visible(layer.id,props.toggles)) continue;
    const style=layerAppearance(layer,props.appearance);
    if(opacity<1)style.color='#f46167';
    ctx.save();
    ctx.globalAlpha*=style.opacity*opacity;
    if(board.format==='gerber') {
      const source=board.layers.find((file,index)=>artworkId(file,index)===layer.id);
      drawGerber(ctx,source,style.color);
    } else paintKiCadLayer(ctx,board,layer.kind,style.color,props.net,layer.kind==='Edge.Cuts'?1.3/scale:0);
    ctx.restore();
  }
}
function applyAlignment(ctx,alignment=identityAlignment) {
  ctx.translate(alignment.x,alignment.y);
  ctx.rotate(alignment.angle*Math.PI/180);
}
function components(ctx, b, toggles, selected, changes, scale, focusChanges, bottom, net) {
  for (const c of b.components) {
    const [x, y, u, v] = extent(c),
      hit = selected === c.ref;
    const diffColor = diffColors[changes?.get(c.ref)];
    const accent = hit ? '#ffffff' : diffColor;
    ctx.save();
    if(focusChanges && !diffColor && !hit) ctx.globalAlpha=0.28;
    if (accent) {
      ctx.fillStyle = accent + '35';
      ctx.strokeStyle = accent;
      ctx.lineWidth = 1.4 / scale;
      ctx.beginPath();
      ctx.roundRect(x - 0.7, y - 0.7, u - x + 1.4, v - y + 1.4, 0.55);
      ctx.fill();
      ctx.stroke();
    }
    if (visible(c.layer === 'B.Cu' ? 'B.SilkS' : 'F.SilkS', toggles) || hit || diffColor) {
      const fs = Math.min(2, Math.max(1, 10 / scale));
      ctx.font = '600 ' + fs + 'px monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      ctx.fillStyle = accent || '#f8fafc';
      uprightText(ctx,c.ref,(x+u)/2,y-.58,bottom);
    }
    ctx.restore();
  }
}
function draw(ctx, props, t, rect) {
  const { board, old, selected, toggles, pins, diff } = props,
    { width: w, height: h } = rect;
  ctx.clearRect(0, 0, w, h); ctx.fillStyle='#0d1117'; ctx.fillRect(0,0,w,h);
  const [x, y, u, v] = props.cameraBounds || board.bounds;
  const camera = cameraFor([x,y,u,v],rect,t,props.bottom,props.rotation);
  const {dx,dy,scale,a,b,c,d}=camera;
  ctx.save(); ctx.transform(a,b,c,d,dx,dy);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const changed = new Map();
  if (old || props.showDifferences) {
    for (const d of diff) if (!changed.has(d.ref) || d.kind === 'moved') changed.set(d.ref, d.kind);
  }
  if(props.xorActive) {
    const result=props.xorResult;
    if(result) ctx.drawImage(result.canvas,result.bounds[0],result.bounds[1],result.width/result.scale,result.height/result.scale);
    ctx.restore();
    return camera;
  }
  if(props.sourceAlignment) applyAlignment(ctx,props.sourceAlignment);
  if(board.format==='kicad'&&visible('Edge.Cuts',toggles)) substrate(ctx,board,props.mask);
  if(old) {
    ctx.save();
    applyAlignment(ctx,props.alignment);
    artwork(ctx,old,props,scale,.55);
    ctx.restore();
  }
  artwork(ctx,board,props,scale,(old||props.showDifferences)&&props.focusChanges ? .32 : 1);
  if(board.format==='kicad') {
    if (old) {
      ctx.save();
      applyAlignment(ctx,props.alignment);
      ctx.strokeStyle = diffColors.moved;
      ctx.lineWidth = 1.5 / scale;
      ctx.setLineDash([3 / scale, 3 / scale]);
      for (const c of old.components.filter((c) => ['moved', 'removed'].includes(changed.get(c.ref)))) {
        const [a, b, d, e] = extent(c);
        const removed = changed.get(c.ref) === 'removed';
        ctx.strokeStyle = selected === c.ref ? "#fff" : removed ? diffColors.removed : diffColors.moved;
        ctx.setLineDash(removed ? [] : [3 / scale, 3 / scale]);
        if (removed) {
          ctx.fillStyle = diffColors.removed + '38';
          ctx.fillRect(a - 0.45, b - 0.45, d - a + 0.9, e - b + 0.9);
          ctx.fillStyle = diffColors.removed;
          ctx.font = 'bold ' + 11 / scale + 'px monospace';
          uprightText(ctx,c.ref,a,b-.7,props.bottom);
        }
        ctx.strokeRect(a - 0.45, b - 0.45, d - a + 0.9, e - b + 0.9);
      }
      ctx.strokeStyle = diffColors.modified;
      ctx.setLineDash([3 / scale, 3 / scale]);
      if (changed.has('BOARD') && visible('Edge.Cuts',toggles))
        for (const g of old.graphics.filter((g) => g.layer === 'Edge.Cuts')) {
          stroke(ctx, g.points);
          ctx.stroke();
        }
      ctx.restore();
    }
    if (changed.has('BOARD') && visible('Edge.Cuts', toggles)) {
      ctx.strokeStyle = selected === 'BOARD' ? '#fff' : diffColors.modified;
      ctx.lineWidth = (selected === 'BOARD' ? 3 : 1.6) / scale;
      for (const edge of board.graphics.filter(g => g.layer === 'Edge.Cuts')) {
        stroke(ctx, edge.points); ctx.stroke();
      }
    }
    components(ctx, board, toggles, selected, changed, scale, (old || props.showDifferences) && props.focusChanges, props.bottom, props.net);
    const counts = new Map();
    for (const p of pins.filter((p) => !p.resolved)) {
      const c = board.components.find((c) => c.ref === p.componentRef);
      if (!c) continue;
      const i = counts.get(c.ref) || 0;
      counts.set(c.ref, i + 1);
      const px = c.x + (10 + i * 15) / scale,
        py = c.y - 12 / scale;
      ctx.beginPath();
      ctx.fillStyle = '#efe2ac';
      ctx.arc(px, py, 7.5 / scale, 0, 2 * Math.PI);
      ctx.fill();
      ctx.fillStyle = '#23291e';
      ctx.font = 'bold ' + 10 / scale + 'px monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      uprightText(ctx,String(p.number),px,py,props.bottom);
    }
  }
  ctx.restore();
  return camera;
}

function paintView(ctx, props, pan, viewport, drawOverlay) {
  const { sideBySide, board, baselinePins } = props;
  if (!sideBySide) {
    const camera = draw(ctx, props, pan, viewport);
    drawOverlay?.(camera);
    return camera;
  }
  const pane = { ...viewport, width: viewport.width / 2 };
  let camera;
  for (const [index, source] of [sideBySide, board].entries()) {
    ctx.save();
    ctx.translate(index * pane.width, 0);
    ctx.beginPath(); ctx.rect(0, 0, pane.width, pane.height); ctx.clip();
    camera = draw(ctx, { ...props, board: source, sourceAlignment:index===0?props.alignment:null, showDifferences: true, pins: index === 0 ? baselinePins : props.pins }, pan, pane);
    drawOverlay?.(camera);
    ctx.fillStyle = '#e2e8f0'; ctx.font = '12px sans-serif';
    ctx.textAlign = 'left'; ctx.textBaseline = 'top';
    ctx.fillText(index === 0 ? 'Older' : 'Newer', 10, 10);
    ctx.restore();
  }
  ctx.fillStyle = '#64748b'; ctx.fillRect(pane.width, 0, 1, pane.height);
  return camera;
}

export default function Board(props) {
  const canvas = useRef(null), wrapper = useRef(null), camera = useRef(null), drag = useRef(null);
  const [t, setT] = useState({ x: 0, y: 0, zoom: 1 });
  const [size, setSize] = useState(null);
  const [hover, setHover] = useState(null), [cursor, setCursor] = useState(null);
  const [measuring, setMeasuring] = useState(false), [points, setPoints] = useState([]);
  const [fullscreen, setFullscreen] = useState(false), [maximized, setMaximized] = useState(false);
  const [exportError, setExportError] = useState('');
  const [rotation,setRotation]=useState(0),[snap,setSnap]=useState(true),[snapLabel,setSnapLabel]=useState('');
  const { bottom, units, sideBySide } = props;
  const snapPoints=useMemo(()=>snapCandidates(props.board,props.toggles,(l,i)=>visible(artworkId(l,i),props.toggles)).map(h=>({...h,point:transformPoint(h.point,props.sourceAlignment||identityAlignment)})),[props.board,props.toggles,props.sourceAlignment]);
  const olderPoints=useMemo(()=>snapCandidates(sideBySide||props.old,props.toggles,(l,i)=>visible(artworkId(l,i),props.toggles)).map(h=>({...h,point:transformPoint(h.point,props.alignment)})),[sideBySide,props.old,props.toggles,props.alignment]);
  const paneWidth = size && size.width / (sideBySide ? 2 : 1);
  const canMeasure = (!props.xorActive||!!props.xorResult)&&[props.board,sideBySide,props.old].filter(Boolean).every(board=>board.format!=='gerber'||board.layers.every((layer,index)=>!visible(artworkId(layer,index),props.toggles)||layer.coordinatesVerified!==false));

  function fit() {
    setHover(null);
    setT({ x: 0, y: 0, zoom: 1 });
  }
  function cancel() {
    setMeasuring(false);
    setPoints([]);
  }
  function zoom(factor, point) {
    if (size) setT(prev => zoomAt(prev, factor, { ...size, width: paneWidth }, point));
  }
  useEffect(() => { fit(); cancel(); setCursor(null); }, [props.revisionKey, props.board.format]);
  useEffect(() => { cancel(); setCursor(null); }, [props.board.name, canMeasure]);
  useEffect(() => {
    let frame;
    const observer = new ResizeObserver(([e]) => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => setSize({ width: e.contentRect.width, height: e.contentRect.height }));
    });
    observer.observe(canvas.current);
    const resize=()=>{const rect=canvas.current?.getBoundingClientRect();if(rect)setSize({width:rect.width,height:rect.height});};
    window.addEventListener('resize',resize);
    return () => { observer.disconnect(); cancelAnimationFrame(frame); window.removeEventListener('resize',resize); };
  }, []);
  useEffect(() => {
    const source = props.focus?.baseline && sideBySide ? sideBySide : props.board;
    const part = source.components.find(c => c.ref === props.focus?.ref) ||
      (sideBySide || props.old)?.components.find(c => c.ref === props.focus?.ref);
    if ((!part&&!props.focus?.point) || !camera.current || !size) return;
    const point=props.focus?.point||((source===sideBySide||props.sourceAlignment||(props.old&&part&&!props.board.components.includes(part)))?transformPoint([part.x,part.y],props.alignment):[part.x,part.y]);
    const [x, y] = toScreen(camera.current, point);
    setT(prev => ({ ...prev, x: prev.x + paneWidth / 2 - x, y: prev.y + size.height / 2 - y }));
  }, [props.focus]);
  const escState = useRef({});
  escState.current = { measuring, pointsLen: points.length, maximized, fullscreen, selected: props.selected, onClearSelection: props.onClearSelection };
  useEffect(() => {
    const key = e => {
      if (e.key !== 'Escape' || document.querySelector('dialog[open]')) return;
      const s = escState.current;
      if (s.measuring || s.pointsLen > 0) { cancel(); return; }
      if (s.maximized) { setMaximized(false); return; }
      if (s.fullscreen) { document.exitFullscreen?.().catch(() => {}); return; }
      if (s.selected && s.onClearSelection) s.onClearSelection();
    };
    const change = () => setFullscreen(document.fullscreenElement === wrapper.current);
    window.addEventListener('keydown', key);
    document.addEventListener('fullscreenchange', change);
    return () => {
      window.removeEventListener('keydown', key);
      document.removeEventListener('fullscreenchange', change);
    };
  }, []);
  // Coordinates alone do not trigger artwork redraws unless measuring a live second point.
  const measurementCursor = measuring && points.length === 1 ? cursor : null;
  useEffect(() => {
    if (!size || !canvas.current || size.width<1 || size.height<1) return;
    const el = canvas.current, dpr = Math.min(window.devicePixelRatio || 1, 3, Math.sqrt(12000000/(size.width*size.height)));
    const frame = requestAnimationFrame(() => {
      if (el.width !== Math.round(size.width * dpr)) el.width = Math.round(size.width * dpr);
      if (el.height !== Math.round(size.height * dpr)) el.height = Math.round(size.height * dpr);
      const ctx = el.getContext('2d');
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const end = points[1] || measurementCursor;
      camera.current = paintView(ctx, { ...props, rotation, mask: 'Green' }, t, size, view => {
        if (!points.length || !end) return;
        const a = toScreen(view, points[0]), b = toScreen(view, end);
        ctx.strokeStyle = ctx.fillStyle = '#fff18a';
        ctx.lineWidth = 1.7;
        stroke(ctx, [a, b]);
        ctx.stroke();
        for (const [x, y] of [a, b]) {
          ctx.beginPath(); ctx.arc(x, y, 4, 0, Math.PI * 2); ctx.fill();
        }
      });
    });
    return () => cancelAnimationFrame(frame);
  }, [props.board, props.old, props.sideBySide, props.cameraBounds, props.bottom,
    props.selected, props.diff, props.focusChanges, props.toggles, props.layerOverrides,
    props.net, props.pins, props.baselinePins, props.appearance, props.alignment, props.sourceAlignment, props.xorActive, props.xorResult, rotation, t, size, points, measurementCursor]);
  useEffect(() => {
    const el = canvas.current;
    const wheel = e => {
      if (!size) return;
      e.preventDefault(); setHover(null);
      const r = el.getBoundingClientRect();
      const x = e.clientX - r.left;
      zoom(Math.exp(-e.deltaY * 0.0015), [x >= paneWidth && sideBySide ? x - paneWidth : x, e.clientY - r.top]);
    };
    el.addEventListener('wheel', wheel, { passive: false });
    return () => el.removeEventListener('wheel', wheel);
  }, [size, sideBySide]);

  function at(e) {
    if (!camera.current) return null;
    const r = canvas.current.getBoundingClientRect();
    const x = e.clientX - r.left;
    const baseline = !!sideBySide && x < paneWidth;
    let point=toWorld(camera.current, [sideBySide && !baseline ? x - paneWidth : x, e.clientY-r.top]);
    const hit=measuring&&snap&&canMeasure&&!props.xorActive?snapPoint(point,baseline?olderPoints:[...snapPoints,...(!sideBySide?olderPoints:[])],8/camera.current.scale):null;
    return {point:hit?.point||point,baseline,snap:hit?.label};
  }
  function componentAt(position) {
    if(!position||!camera.current||props.xorActive) return null;
    const source=position.baseline?sideBySide:props.board;
    const sourceAlignment=position.baseline?props.alignment:props.sourceAlignment;
    const records=source.components.map(component=>({component,alignment:sourceAlignment,older:position.baseline}));
    if(props.old) {
      const refs=new Set(source.components.map(component=>component.ref));
      for(const component of props.old.components) if(!refs.has(component.ref)) records.push({component,alignment:props.alignment,older:true});
    }
    let best=null, distance=Infinity;
    const tolerance=5/camera.current.scale;
    for(const record of records) {
      const a=record.alignment||identityAlignment;
      const local=transformPoint([position.point[0]-a.x,position.point[1]-a.y],{angle:-a.angle});
      const [x,y,u,v]=extent(record.component);
      if(local[0]<x-tolerance||local[0]>u+tolerance||local[1]<y-tolerance||local[1]>v+tolerance) continue;
      const next=Math.hypot(local[0]-record.component.x,local[1]-record.component.y);
      if(next<distance){distance=next;best={...record,local};}
    }
    return best;
  }
  function pointerDown(e) {
    if (e.button !== 0 && e.button !== 1) return;
    setHover(null);
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { x: e.clientX, y: e.clientY, prev: t, moved: false, button: e.button };
  }
  function pointerMove(e) {
    const position = at(e);
    setCursor(position?.point);
    setSnapLabel(position?.snap||'');
    const d = drag.current;
    if (!d) {
      setHover(!measuring && e.pointerType !== 'touch' ? componentAt(position)?.component.ref || null : null);
      return;
    }
    const x = e.clientX-d.x, y = e.clientY-d.y;
    if (Math.hypot(x,y)>3) d.moved = true;
    if (d.moved) setT({ ...d.prev, x: d.prev.x+x, y: d.prev.y+y });
  }
  function pointerUp(e) {
    const d = drag.current;
    drag.current = null;
    if (!d || d.moved || d.button !== 0) return;
    const position = at(e);
    if (!position) return;
    if (measuring) {
      if (points.length === 0) setPoints([position.point]);
      else { setPoints([points[0], position.point]); setMeasuring(false); }
    } else {
      const hit=componentAt(position);
      if(hit) {
        const {component,local,older}=hit;
        const pad=component.pads.find(p=>{
          const [x,y]=transformPoint([local[0]-p.x,local[1]-p.y],{angle:p.angle});
          return Math.abs(x)<=p.w/2&&Math.abs(y)<=p.h/2;
        });
        props.onSelect(component.ref,older,pad?.pin);
      }
    }
  }
  async function toggleFullscreen() {
    if (fullscreen) { await document.exitFullscreen(); return; }
    if (maximized) { setMaximized(false); return; }
    try {
      if (!wrapper.current.requestFullscreen) throw Error('Fullscreen unavailable');
      await wrapper.current.requestFullscreen();
    } catch { setMaximized(true); }
  }
  function exportPng() {
    try {
      canvas.current.toBlob(blob => {
        if(blob){downloadBlob(blob,props.board.name+'.png');setExportError('');}
        else setExportError('PNG export failed.');
      },'image/png');
    } catch(e){setExportError('PNG export failed: '+e.message);}
  }
  const end = points[1] || measurementCursor;
  const result = canMeasure && points.length && end ? measurement(points[0], end, props.board.format) : null;
  const position = cursor && sourcePoint(cursor, props.board.format);
  const selectedPart = props.selected && props.board.components?.find(c => c.ref === props.selected);
  const orientationLabel = (bottom ? 'Bottom (mirrored)' : 'Top')+(rotation?' · '+rotation+'°':'');
  return <div className={'board-shell' + (maximized ? ' maximized' : '')} ref={wrapper}>
    <div className="viewer-controls" aria-label="Board navigation">
      <div className="view-strip" role="group" aria-label="Board orientation">
        <button aria-pressed={!bottom} title="View top side" onClick={() => props.onBottom(false)}>Top</button>
        <button aria-pressed={bottom} title="View bottom side (mirrored)" onClick={() => props.onBottom(true)}>Bottom</button>
      </div>
      <button title="Rotate view clockwise 90 degrees" aria-label="Rotate view" onClick={()=>{setRotation(value=>(value+90)%360);fit();}}>↻ {rotation}°</button>
      <label>Units <select aria-label="Coordinate units" value={units} onChange={e => props.onUnits(e.target.value)}><option value="mm">mm</option><option value="in">in</option></select></label>
      <div className="viewer-icon-bar" role="group" aria-label="Viewer tools">
        <button className="icon-tool" disabled={!canMeasure} aria-pressed={measuring} aria-label="Measure"
          title={canMeasure ? 'Measure distance (Esc to cancel)' : 'Measurement unavailable for the current geometry'}
          onClick={() => { if (measuring) cancel(); else { setPoints([]); setMeasuring(true); } }}>
          <Icon path={icons.measure} />
        </button>
        {props.onToggleLayers && (
          <button className="icon-tool" aria-pressed={!!props.layersOpen} aria-label="Layers" title="Toggle layers and fabrication" onClick={props.onToggleLayers}>
            <Icon path={icons.layers} />
          </button>
        )}
        <button className="icon-tool" aria-label="Reset view" title="Reset view and orientation" onClick={() => { fit(); cancel(); setRotation(0); props.onBottom(false); }}>
          <Icon path={icons.reset} />
        </button>
        <button className="icon-tool" aria-label={fullscreen || maximized ? 'Exit fullscreen' : 'Fullscreen'} title={fullscreen || maximized ? 'Exit fullscreen (Esc)' : 'Fullscreen'} onClick={toggleFullscreen}>
          <Icon path={fullscreen || maximized ? icons.exitFullscreen : icons.fullscreen} />
        </button>
        <button className="icon-tool" disabled={!size||(props.xorActive&&!props.xorResult)} aria-label="Save image" title="Save image (PNG)" onClick={exportPng}>
          <Icon path={icons.save} />
        </button>
      </div>
    </div>
    <div className="stage">
      <canvas ref={canvas} data-camera={JSON.stringify(t)} aria-label="Interactive PCB artwork. Use Components for keyboard inspection."
        className={measuring ? 'measuring' : ''} onPointerDown={pointerDown} onPointerMove={pointerMove}
        onPointerLeave={() => { setHover(null); setCursor(null); }} onPointerUp={pointerUp}
        onPointerCancel={() => { drag.current = null; }} onDoubleClick={() => { if (!measuring && !points.length) fit(); }}/>
      {hover && <div className="canvas-tooltip" role="tooltip">{hover}{componentCategory(hover) && ' · ' + componentCategory(hover)}</div>}
      <div className="orientation-badge" aria-live="polite">{orientationLabel} · {rotation===0&&<>{bottom ? '←X' : 'X→'} {props.board.format === 'gerber' ? 'Y↑' : 'Y↓'}</>}</div>
      <div className="navtools">
        <button onClick={() => zoom(.8)} aria-label="Zoom out" title="Zoom out">−</button><span aria-label="Zoom percentage">{Math.round(t.zoom*100)}%</span>
        <button onClick={() => zoom(1.25)} aria-label="Zoom in" title="Zoom in">+</button>
        <button className="nav-fit" onClick={fit} aria-label="Fit" title="Fit board to view"><Icon path={icons.fit} /></button>
      </div>
      {props.children}
    </div>
    <div className="viewer-status">
      <span>{canMeasure ? (position ? 'X ' + displayLength(position[0],units) + ' · Y ' + displayLength(position[1],units) + ' ' + units : 'X — · Y — ' + units) : 'Measurement unavailable for the current geometry.'}</span>
      {props.selected && <span className="selected-pill">Selected: <strong>{props.selected}</strong>{selectedPart?.value ? ' · ' + selectedPart.value : ''}{props.onClearSelection && <button type="button" aria-label="Clear selection" title="Clear selection (Esc)" onClick={props.onClearSelection}>×</button>}</span>}
      {measuring&&!props.xorActive&&<label><input type="checkbox" checked={snap} onChange={e=>setSnap(e.target.checked)}/>Snap to centers</label>}
      {measuring&&snapLabel&&<span>Snap: {snapLabel}</span>}
      {measuring && <span role="status">{points.length ? 'Select second point' : 'Select first point'} · Esc to cancel</span>}
      {result && <span role="status">Distance {displayLength(result.distance,units)} {units} · ΔX {displayLength(result.dx,units)} · ΔY {displayLength(result.dy,units)} <button onClick={cancel}>Clear</button></span>}
    </div>
    {exportError && <p role="alert">{exportError}</p>}
  </div>;
}
