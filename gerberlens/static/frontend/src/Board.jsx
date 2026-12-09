import React, { useEffect, useRef, useState } from 'react';
import { componentCategory } from './component-category.mjs';
import { drawGerber } from './gerber';
export const layerNames = {
  'F.Cu': 'Top Copper',
  'B.Cu': 'Bottom Copper',
  'In.Cu': 'Inner Copper',
  'F.SilkS': 'Silkscreen',
  'Edge.Cuts': 'Edge Cuts',
  Mask: 'Solder mask openings',
  Drill: 'Drill hits',
  health: 'Health Heatmap',
};
const maskColors = { Green: '#14532d', Black: '#24272d', Blue: '#123f72' };
const diffColors = { added: '#22c55e', modified: '#f59e0b', moved: '#38bdf8', removed: '#ef4444' };
const colors = {
  Mask: '#b088cd',
  Drill: '#b4c5d5',
  'F.Cu': '#e07a5f',
  'B.Cu': '#38bdf8',
  'In.Cu': '#bf96e5',
  'F.SilkS': '#f8fafc',
  'Edge.Cuts': '#e2e8f0',
  '*.Cu': '#f2c94c',
};
export const statusColors = {
  none: '#73848a',
  open: '#6bb4e2',
  done: '#65d289',
  active: '#f4bb62',
  blocker: '#ff716f',
};
const fabricationOrder = ['B.Cu', 'In.Cu', 'F.Cu', 'Mask', 'F.SilkS', 'Edge.Cuts', 'Drill'];
const sourceLayer = (l) => (l === 'B.SilkS' ? 'F.SilkS' : l);
function visible(layer, toggles) {
  return layer === '*.Cu' ? toggles['F.Cu'] || toggles['B.Cu'] : toggles[sourceLayer(layer)];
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
    x0 = Math.min(x0, p.x - p.w / 2);
    x1 = Math.max(x1, p.x + p.w / 2);
    y0 = Math.min(y0, p.y - p.h / 2);
    y1 = Math.max(y1, p.y + p.h / 2);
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
function artwork(ctx, b, toggles, scale) {
  for (const g of b.graphics) {
    if (!visible(g.layer, toggles)) continue;
    ctx.strokeStyle = ctx.fillStyle = colors[sourceLayer(g.layer)] || '#91a79c';
    ctx.lineWidth = Math.max(g.layer === 'Edge.Cuts' ? 1.3 / scale : 0.07, g.width);
    if (g.points.length === 1) {
      ctx.beginPath();
      ctx.arc(...g.points[0], g.width / 2, 0, 2 * Math.PI);
      ctx.fill();
      if (g.drill > 0) {
        ctx.beginPath();
        ctx.fillStyle = '#0d1117';
        ctx.arc(...g.points[0], g.drill / 2, 0, Math.PI * 2);
        ctx.fill();
      }
    } else {
      stroke(ctx, g.points);
      if (g.fill) ctx.fill();
      else ctx.stroke();
    }
  }
}
function components(ctx, b, toggles, health, selected, changes, scale) {
  for (const c of b.components) {
    const [x, y, u, v] = extent(c),
      state = health?.byRef?.[c.ref]?.state,
      hit = selected === c.ref;
    const color = toggles.health && state ? statusColors[state] : null;
    const diffColor = diffColors[changes?.get(c.ref)];
    const accent = diffColor || (hit ? '#ffffff' : color);
    if (accent) {
      ctx.fillStyle = accent + '35';
      ctx.strokeStyle = accent;
      ctx.lineWidth = 1.4 / scale;
      ctx.beginPath();
      ctx.roundRect(x - 0.7, y - 0.7, u - x + 1.4, v - y + 1.4, 0.55);
      ctx.fill();
      ctx.stroke();
    }
    if (diffColor && color) {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(u + 1, y - 0.9, 3.2 / scale, 0, Math.PI * 2);
      ctx.fill();
    }
    for (const p of c.pads) {
      if (!p.layers.some((l) => visible(l, toggles))) continue;
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate((-p.angle * Math.PI) / 180);
      ctx.fillStyle = p.padType === 'np_thru_hole' ? '#0d1117' : '#f2c94c';
      ctx.beginPath();
      if (p.shape === 'circle' || p.shape === 'oval') ctx.ellipse(0, 0, p.w / 2, p.h / 2, 0, 0, 2 * Math.PI);
      else ctx.roundRect(-p.w / 2, -p.h / 2, p.w, p.h, p.shape === 'roundrect' ? Math.min(p.w, p.h) / 5 : 0);
      ctx.fill();
      if (p.drill) {
        ctx.beginPath();
        ctx.fillStyle = '#0d1117';
        ctx.ellipse(
          ...(p.drillOffset || [0, 0]),
          p.drill / 2,
          (p.drillHeight || p.drill) / 2,
          0,
          0,
          2 * Math.PI,
        );
        ctx.fill();
      }
      ctx.restore();
    }
    if (toggles['F.SilkS'] || hit || color) {
      const fs = Math.min(2, Math.max(1, 10 / scale));
      ctx.font = '600 ' + fs + 'px monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      ctx.fillStyle = accent || '#f8fafc';
      ctx.fillText(c.ref, (x + u) / 2, y - 0.58);
    }
  }
}
function draw(ctx, props, t, rect) {
  const { board, old, selected, toggles, health, pins, diff } = props,
    { width: w, height: h } = rect;
  ctx.clearRect(0, 0, w, h);
  const [x, y, u, v] = old
    ? board.bounds.map((value, i) =>
        i < 2 ? Math.min(value, old.bounds[i]) : Math.max(value, old.bounds[i]),
      )
    : board.bounds;
  const scale = Math.min((w - 64) / Math.max(u - x, 2), (h - 70) / Math.max(v - y, 2)) * t.zoom;
  const dx = w / 2 - ((x + u) * scale) / 2 + t.x,
    dy = h / 2 - ((y + v) * scale) / 2 + t.y;
  ctx.save();
  ctx.translate(dx, dy);
  ctx.scale(scale, scale);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const changed = new Map();
  if (old) for (const d of diff) if (!changed.has(d.ref) || d.kind === 'moved') changed.set(d.ref, d.kind);
  if (board.format === 'gerber') {
    for (const layer of board.layers.toSorted(
      (a, b) => fabricationOrder.indexOf(a.layer) - fabricationOrder.indexOf(b.layer),
    ))
      if (visible(layer.layer, toggles)) drawGerber(ctx, layer, colors[sourceLayer(layer.layer)]);
  } else {
    substrate(ctx, board, props.mask);
    artwork(ctx, board, toggles, scale);
    if (old) {
      ctx.save();
      ctx.strokeStyle = diffColors.moved;
      ctx.lineWidth = 1.5 / scale;
      ctx.setLineDash([3 / scale, 3 / scale]);
      for (const c of old.components.filter((c) => ['moved', 'removed'].includes(changed.get(c.ref)))) {
        const [a, b, d, e] = extent(c);
        const removed = changed.get(c.ref) === 'removed';
        ctx.strokeStyle = removed ? diffColors.removed : diffColors.moved;
        ctx.setLineDash(removed ? [] : [3 / scale, 3 / scale]);
        if (removed) {
          ctx.fillStyle = diffColors.removed + '38';
          ctx.fillRect(a - 0.45, b - 0.45, d - a + 0.9, e - b + 0.9);
          ctx.fillStyle = diffColors.removed;
          ctx.font = 'bold ' + 11 / scale + 'px monospace';
          ctx.fillText(c.ref, a, b - 0.7);
        }
        ctx.strokeRect(a - 0.45, b - 0.45, d - a + 0.9, e - b + 0.9);
      }
      ctx.strokeStyle = diffColors.modified;
      ctx.setLineDash([3 / scale, 3 / scale]);
      if (changed.has('BOARD') && toggles['Edge.Cuts'])
        for (const g of old.graphics.filter((g) => g.layer === 'Edge.Cuts')) {
          stroke(ctx, g.points);
          ctx.stroke();
        }
      ctx.restore();
    }
    components(ctx, board, toggles, health, selected, changed, scale);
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
      ctx.fillText(String(p.number), px, py);
    }
  }
  ctx.restore();
  return { dx, dy, scale };
}
export default function Board(props) {
  const canvas = useRef(null),
    camera = useRef(null),
    drag = useRef(null),
    [t, setT] = useState({ x: 0, y: 0, zoom: 1 }),
    [size, setSize] = useState(null),
    [hover, setHover] = useState(null),
    [mask, setMask] = useState('Green');
  const fit = () => {
    setHover(null);
    setT({ x: 0, y: 0, zoom: 1 });
  };
  const zoom = (factor, point) =>
    setT((prev) => {
      const z = Math.max(0.25, Math.min(12, prev.zoom * factor)),
        f = z / prev.zoom;
      const x = point ? point.x - size.width / 2 : 0,
        y = point ? point.y - size.height / 2 : 0;
      return { zoom: z, x: x + (prev.x - x) * f, y: y + (prev.y - y) * f };
    });
  useEffect(() => {
    fit();
    setHover(null);
  }, [props.board?.name]);
  useEffect(() => {
    const observer = new ResizeObserver(([e]) =>
      setSize({ width: e.contentRect.width, height: e.contentRect.height }),
    );
    observer.observe(canvas.current);
    return () => observer.disconnect();
  }, []);
  const pingStart = useRef(-Infinity);
  useEffect(() => {
    const part = props.board?.components.find((c) => c.ref === props.focus?.ref);
    if (!part || !size) return;
    const bounds = props.old
      ? props.board.bounds.map((v, i) =>
          i < 2 ? Math.min(v, props.old.bounds[i]) : Math.max(v, props.old.bounds[i]),
        )
      : props.board.bounds;
    const [x, y, u, v] = bounds;
    const scale = Math.min((size.width - 64) / Math.max(u - x, 2), (size.height - 70) / Math.max(v - y, 2));
    pingStart.current = performance.now();
    setT((prev) => ({
      zoom: prev.zoom,
      x: ((x + u) / 2 - part.x) * scale * prev.zoom,
      y: ((y + v) / 2 - part.y) * scale * prev.zoom,
    }));
  }, [props.focus, props.board, props.old, size]);
  useEffect(() => {
    if (!size || !canvas.current || !props.board) return;
    const el = canvas.current,
      dpr = window.devicePixelRatio || 1;
    let frame;
    function paint(now) {
      if (el.width !== Math.round(size.width * dpr)) el.width = Math.round(size.width * dpr);
      if (el.height !== Math.round(size.height * dpr)) el.height = Math.round(size.height * dpr);
      const ctx = el.getContext('2d');
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      camera.current = draw(ctx, { ...props, mask }, t, size);
      const progress = (now - pingStart.current) / 1400;
      const part = props.board.components.find((c) => c.ref === props.selected);
      if (part && progress >= 0 && progress < 1) {
        const { dx, dy, scale } = camera.current;
        const x = dx + part.x * scale,
          y = dy + part.y * scale;
        const [l, top, r, b] = extent(part);
        ctx.save();
        ctx.fillStyle = 'rgba(6,10,16,' + 0.28 * (1 - progress) + ')';
        ctx.beginPath();
        ctx.rect(0, 0, size.width, size.height);
        ctx.rect(dx + l * scale - 3, dy + top * scale - 3, (r - l) * scale + 6, (b - top) * scale + 6);
        ctx.fill('evenodd');
        ctx.strokeStyle = '#fff';
        ctx.lineWidth = 2;
        ctx.strokeRect(dx + l * scale - 3, dy + top * scale - 3, (r - l) * scale + 6, (b - top) * scale + 6);
        for (const delay of [0, 0.22]) {
          const phase = (progress - delay) / (1 - delay);
          if (phase < 0) continue;
          ctx.strokeStyle = 'rgba(255,94,86,' + (1 - phase) + ')';
          ctx.beginPath();
          ctx.arc(x, y, 7 + 44 * phase, 0, Math.PI * 2);
          ctx.stroke();
        }
        ctx.restore();
        frame = requestAnimationFrame(paint);
      }
    }
    frame = requestAnimationFrame(paint);
    return () => cancelAnimationFrame(frame);
  }, [props, t, size, mask]);
  useEffect(() => {
    const el = canvas.current;
    const wheel = (e) => {
      if (!size) return;
      e.preventDefault();
      setHover(null);
      const r = el.getBoundingClientRect();
      zoom(Math.exp(-e.deltaY * 0.0015), { x: e.clientX - r.left, y: e.clientY - r.top });
    };
    el.addEventListener('wheel', wheel, { passive: false });
    return () => el.removeEventListener('wheel', wheel);
  }, [size]);
  function componentAt(e) {
    if (!camera.current || !props.board?.components.length) return;

    const r = canvas.current.getBoundingClientRect(),
      { dx, dy, scale } = camera.current;
    const x = (e.clientX - r.left - dx) / scale,
      y = (e.clientY - r.top - dy) / scale;
    const candidates = props.board.components.filter((c) => {
      const [a, b, u, v] = extent(c),
        p = 5 / scale;
      return x >= a - p && x <= u + p && y >= b - p && y <= v + p;
    });
    candidates.sort((a, b) => Math.hypot(x - a.x, y - a.y) - Math.hypot(x - b.x, y - b.y));
    return candidates[0];
  }
  return (
    <div className="stage">
      <canvas
        ref={canvas}
        aria-label="Interactive PCB artwork. Use the component selector for keyboard inspection."
        onPointerDown={(e) => {
          setHover(null);
          e.currentTarget.setPointerCapture(e.pointerId);
          drag.current = { x: e.clientX, y: e.clientY, prev: t, moved: false };
        }}
        onPointerMove={(e) => {
          const d = drag.current;
          if (!d) {
            const component = componentAt(e);
            setHover(e.pointerType === 'touch' ? null : component?.ref || null);
            return;
          }
          const x = e.clientX - d.x,
            y = e.clientY - d.y;
          if (Math.hypot(x, y) > 3) d.moved = true;
          if (d.moved) setT({ ...d.prev, x: d.prev.x + x, y: d.prev.y + y });
        }}
        onPointerLeave={() => setHover(null)}
        onPointerUp={(e) => {
          const d = drag.current;
          drag.current = null;
          const c = d && !d.moved && componentAt(e);
          if (c) props.onSelect(c.ref);
        }}
        onPointerCancel={() => {
          drag.current = null;
        }}
        onDoubleClick={fit}
      />
      {hover && (
        <div className="canvas-tooltip" role="tooltip">
          {hover}
          {componentCategory(hover) && ' · ' + componentCategory(hover)}
        </div>
      )}
      {props.board && (
        <>
          <div className="navtools">
            {props.board.format === 'kicad' && (
              <select aria-label="Solder mask theme" value={mask} onChange={(e) => setMask(e.target.value)}>
                {Object.keys(maskColors).map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            )}
            <button onClick={() => zoom(0.8)} aria-label="Zoom out">
              −
            </button>
            <span>{Math.round(t.zoom * 100)}%</span>
            <button onClick={() => zoom(1.25)} aria-label="Zoom in">
              +
            </button>
            <button onClick={fit}>Fit</button>
          </div>
        </>
      )}
      {props.children}
    </div>
  );
}
