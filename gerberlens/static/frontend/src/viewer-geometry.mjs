export function cameraFor(bounds, size, pan, bottom = false) {
  const [x, y, u, v] = bounds;
  const scale = Math.min(Math.max(1, size.width - 64) / Math.max(u - x, 2), Math.max(1, size.height - 70) / Math.max(v - y, 2)) * pan.zoom;
  const sx = bottom ? -scale : scale;
  return { scale, sx, dx: size.width / 2 - (x + u) * sx / 2 + pan.x, dy: size.height / 2 - (y + v) * scale / 2 + pan.y };
}

export const toScreen = (c, [x, y]) => [c.dx + x * c.sx, c.dy + y * c.scale];
export const toWorld = (c, [x, y]) => [(x - c.dx) / c.sx, (y - c.dy) / c.scale];

export function zoomAt(pan, factor, size, point = [size.width / 2, size.height / 2]) {
  const zoom = Math.max(0.25, Math.min(24, pan.zoom * factor));
  const ratio = zoom / pan.zoom;
  const x = point[0] - size.width / 2, y = point[1] - size.height / 2;
  return { zoom, x: x + (pan.x - x) * ratio, y: y + (pan.y - y) * ratio };
}

export const sourcePoint = ([x, y], format) => [x, format === 'gerber' ? -y : y];
export function measurement(a, b, format) {
  const start = sourcePoint(a, format), end = sourcePoint(b, format);
  const dx = end[0] - start[0], dy = end[1] - start[1];
  return { distance: Math.hypot(dx, dy), dx, dy };
}

export function displayLength(value, units) {
  return (value / (units === 'in' ? 25.4 : 1)).toFixed(units === 'in' ? 4 : 3);
}
