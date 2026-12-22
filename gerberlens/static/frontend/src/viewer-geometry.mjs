export const identityAlignment = Object.freeze({ x: 0, y: 0, angle: 0 });

export function transformPoint([x, y], { x: dx = 0, y: dy = 0, angle = 0 } = {}) {
  const radians = angle * Math.PI / 180;
  const cos = Math.cos(radians), sin = Math.sin(radians);
  return [x * cos - y * sin + dx, x * sin + y * cos + dy];
}

export function transformedBounds(bounds, transform) {
  const [x,y,u,v] = bounds;
  const corners = [[x,y],[x,v],[u,y],[u,v]].map(point => transformPoint(point, transform));
  return [Math.min(...corners.map(p=>p[0])),Math.min(...corners.map(p=>p[1])),
    Math.max(...corners.map(p=>p[0])),Math.max(...corners.map(p=>p[1]))];
}

export function unionBounds(a,b) {
  return [Math.min(a[0],b[0]),Math.min(a[1],b[1]),Math.max(a[2],b[2]),Math.max(a[3],b[3])];
}

export function cameraFor(bounds, size, pan, bottom = false, angle = 0) {
  const [x,y,u,v] = bounds;
  const center = [(x+u)/2,(y+v)/2];
  const rotated = transformedBounds(bounds, { angle });
  const scale = Math.min(Math.max(1, size.width-64)/Math.max(rotated[2]-rotated[0],2),
    Math.max(1,size.height-70)/Math.max(rotated[3]-rotated[1],2))*pan.zoom;
  const sx = bottom ? -scale : scale;
  const radians = angle*Math.PI/180, c=Math.cos(radians), s=Math.sin(radians);
  const a=sx*c,b=scale*s,d=scale*c,m=-sx*s;
  return {scale,sx,a,b,c:m,d,dx:size.width/2+pan.x-a*center[0]-m*center[1],
    dy:size.height/2+pan.y-b*center[0]-d*center[1]};
}

export const toScreen = (c,[x,y]) => [c.dx+c.a*x+c.c*y,c.dy+c.b*x+c.d*y];
export function toWorld(c,[x,y]) {
  const dx=x-c.dx,dy=y-c.dy,det=c.a*c.d-c.b*c.c;
  return [(c.d*dx-c.c*dy)/det,(-c.b*dx+c.a*dy)/det];
}

export function alignDrills(older,newer) {
  if(older.length!==2||newer.length!==2) throw Error('Select two corresponding drill holes per source.');
  const vector = points => [points[1][0]-points[0][0],points[1][1]-points[0][1]];
  const a=vector(older),b=vector(newer),la=Math.hypot(...a),lb=Math.hypot(...b);
  if(la<0.1||lb<0.1) throw Error('Choose two distinct drill centers.');
  const angle=(Math.atan2(b[1],b[0])-Math.atan2(a[1],a[0]))*180/Math.PI;
  const [x,y]=transformPoint(older[0],{angle});
  const alignment={x:newer[0][0]-x,y:newer[0][1]-y,angle};
  return {alignment,residual:Math.abs(la-lb)};
}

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
