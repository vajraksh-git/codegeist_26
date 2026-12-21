// Render each plotted layer on its own transparent surface so clear polarity removes
// copper from that layer only. All Gerber coordinates are converted from Y-up at draw time.
function shapePath(s) {
  const path = new Path2D();
  if (s.type === 'circle') path.arc(s.cx, s.cy, s.r, 0, 2 * Math.PI);
  if (s.type === 'rect')
    path.roundRect(s.cx - s.width / 2, s.cy - s.height / 2, s.width, s.height, Math.max(0, s.r || 0));
  if (s.type === 'poly') {
    s.points.forEach(([x, y], i) => (i ? path.lineTo(x, y) : path.moveTo(x, y)));
    path.closePath();
  }
  if (s.type === 'ring') {
    path.arc(s.cx, s.cy, s.r + s.width / 2, 0, 2 * Math.PI);
    if (s.r > s.width / 2) {
      path.moveTo(s.cx + s.r - s.width / 2, s.cy);
      path.arc(s.cx, s.cy, s.r - s.width / 2, 0, 2 * Math.PI, true);
    }
  }
  return path;
}
function flashShape(shapes, pixelScale, color) {
  const image = new Path2D();
  const parts = [];
  let clear = false;
  const box = [Infinity, Infinity, -Infinity, -Infinity];
  function include(x, y) {
    box[0] = Math.min(box[0], x);
    box[1] = Math.min(box[1], y);
    box[2] = Math.max(box[2], x);
    box[3] = Math.max(box[3], y);
  }
  for (const shape of shapes) {
    if (shape.type === 'layer') {
      clear = shape.polarity === 'clear';
      continue;
    }
    const s = shape.clip || shape,
      path = shapePath(s);
    if (s.type === 'poly') s.points.forEach(([x, y]) => include(x, y));
    else {
      const rx = s.type === 'rect' ? s.width / 2 : s.r + (s.width || 0) / 2;
      const ry = s.type === 'rect' ? s.height / 2 : rx;
      include(s.cx - rx, s.cy - ry);
      include(s.cx + rx, s.cy + ry);
    }
    let clip;
    if (shape.type === 'clip') {
      clip = new Path2D();
      shape.shape.forEach((primitive) => clip.addPath(shapePath(primitive)));
    }
    image.addPath(path);
    parts.push({ path, clip, clear });
  }
  if (!parts.some((p) => p.clip || p.clear)) return { image };

  // Compose a macro in aperture-local coordinates before stamping it. A hole in
  // a flash must reveal any trace beneath the pad, even on a clear-polarity layer.
  const [x, y, u, v] = box,
    w = u - x,
    h = v - y;
  if (!Number.isFinite(w) || w <= 0 || h <= 0) return { image: new Path2D() };
  const scale = Math.min(Math.max(pixelScale, 1), 2046 / Math.max(w, h));
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(w * scale) + 2;
  canvas.height = Math.ceil(h * scale) + 2;
  const g = canvas.getContext('2d');
  g.setTransform(scale, 0, 0, scale, 1 - x * scale, 1 - y * scale);
  g.fillStyle = color;
  for (const p of parts) {
    g.save();
    g.globalCompositeOperation = p.clear ? 'destination-out' : 'source-over';
    if (p.clip) g.clip(p.clip);
    g.fill(p.path);
    g.restore();
  }
  return { canvas, x: x - 1 / scale, y: y - 1 / scale, w: canvas.width / scale, h: canvas.height / scale };
}
function paintPad(ctx, stamp, x, y) {
  ctx.save();
  ctx.translate(x, y);
  if (stamp.image) ctx.fill(stamp.image);
  else ctx.drawImage(stamp.canvas, stamp.x, stamp.y, stamp.w, stamp.h);
  ctx.restore();
}
const scratchSurfaces = new WeakMap();
export function drawGerber(ctx, layer, color) {
  let surface = scratchSurfaces.get(ctx.canvas);
  if (!surface) {
    surface = document.createElement('canvas');
    scratchSurfaces.set(ctx.canvas, surface);
  }
  if (surface.width !== ctx.canvas.width) surface.width = ctx.canvas.width;
  if (surface.height !== ctx.canvas.height) surface.height = ctx.canvas.height;
  const g = surface.getContext('2d');
  g.resetTransform();
  g.globalCompositeOperation = 'source-over';
  g.clearRect(0, 0, surface.width, surface.height);
  g.setTransform(ctx.getTransform());
  g.scale(layer.scale, -layer.scale);
  g.strokeStyle = color;
  g.fillStyle = color;
  g.lineCap = 'round';
  g.lineJoin = 'round';
  const padColor = /\.Cu$/.test(layer.layer) ? '#f2c94c' : color;
  const tools = new Map();
  let offsets = [[0, 0]];
  for (const cmd of layer.commands) {
    if (cmd.type === 'shape') {
      tools.set(cmd.tool, flashShape(cmd.shape, Math.abs(g.getTransform().a), padColor));
      continue;
    }
    if (cmd.type === 'repeat') {
      offsets = cmd.offsets.length ? cmd.offsets : [[0, 0]];
      continue;
    }
    if (cmd.type === 'polarity') {
      g.globalCompositeOperation = cmd.polarity === 'clear' ? 'destination-out' : 'source-over';
      continue;
    }
    for (const [dx, dy] of offsets) {
      g.save();
      g.translate(dx, dy);
      if (cmd.type === 'pad' && tools.has(cmd.tool)) {
        g.fillStyle = padColor;
        paintPad(g, tools.get(cmd.tool), cmd.x, cmd.y);
      }
      if (cmd.path) {
        g.beginPath();
        let end;
        for (const s of cmd.path) {
          if (!end || s.start[0] !== end[0] || s.start[1] !== end[1]) g.moveTo(...s.start.slice(0, 2));
          if (s.type === 'arc')
            g.arc(
              ...s.center,
              s.radius,
              s.start[2],
              s.start[2] + (s.dir === 'cw' ? -s.sweep : s.sweep),
              s.dir === 'cw',
            );
          else g.lineTo(...s.end.slice(0, 2));
          end = s.end;
        }
        if (cmd.type === 'fill') g.fill('evenodd');
        else {
          g.lineWidth = cmd.width;
          g.stroke();
        }
      }
      g.restore();
    }
  }
  ctx.save();
  ctx.resetTransform();
  ctx.drawImage(surface, 0, 0);
  ctx.restore();
}
