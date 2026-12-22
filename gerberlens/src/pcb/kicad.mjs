const child = (node, tag) => node?.find((item) => Array.isArray(item) && item[0] === tag);
const children = (node, tag) => (node || []).filter((item) => Array.isArray(item) && item[0] === tag);
const value = (node, tag, fallback = '') => child(node, tag)?.[1] ?? fallback;

export function parseSExpression(source, expected) {
  const root = [],
    stack = [root];
  const tokens = /\s+|;[^\n]*|"(?:\\.|[^"\\])*"|[()]|[^\s();"\\]+/gy;
  for (let offset = 0; offset < source.length; ) {
    tokens.lastIndex = offset;
    const token = tokens.exec(source)?.[0];
    if (!token) throw Error('Invalid KiCad token at character ' + offset);
    offset = tokens.lastIndex;
    if (/^[\s;]/.test(token)) continue;
    if (token === '(') {
      if (stack.length > 256) throw Error('KiCad nesting exceeds 256 levels.');
      const list = [];
      stack.at(-1).push(list);
      stack.push(list);
    } else if (token === ')') {
      if (stack.length === 1) throw Error('Unexpected closing parenthesis.');
      stack.pop();
    } else {
      stack.at(-1).push(token.startsWith('"') ? token.slice(1, -1).replace(/\\(["\\])/g, '$1') : token);
    }
  }
  if (stack.length !== 1 || root.length !== 1 || !Array.isArray(root[0]) || (expected && root[0][0] !== expected))
    throw Error('Expected one complete '+(expected||'KiCad')+' document.');
  return root[0];
}
function number(v) {
  const n = Number(v);
  if (v === '' || v == null || !Number.isFinite(n) || Math.abs(n) > 100000) throw Error('Invalid coordinate in KiCad geometry.');
  return n;
}
const xy = (n) => [number(n?.[1]), number(n?.[2])];
export const rounded = (n) => Math.round(n * 1e5) / 1e5;
const tau = Math.PI * 2;
function arcPoints(a, m, b) {
  const [x, y] = a,
    u = m[0] - x,
    v = m[1] - y,
    p = b[0] - x,
    q = b[1] - y;
  const d = 2 * (u * q - v * p);
  if (Math.abs(d) < 1e-9) return [a, m, b];
  const cx = x + ((u * u + v * v) * q - (p * p + q * q) * v) / d;
  const cy = y + (u * (p * p + q * q) - p * (u * u + v * v)) / d;
  const angle = (pt) => Math.atan2(pt[1] - cy, pt[0] - cx);
  const start = angle(a),
    end = (angle(b) - start + tau) % tau;
  const sweep = (angle(m) - start + tau) % tau <= end ? end : end - tau;
  const r = Math.hypot(x - cx, y - cy),
    steps = Math.max(2, Math.ceil(Math.abs(sweep) * 16));
  const t = Array.from({ length: steps + 1 }, (_, i) => i / steps);
  // Include the extrema to preserve board dimensions even on rounded edges.
  for (let i = 0; i < 4; i++) {
    const delta =
      sweep > 0 ? ((i * Math.PI) / 2 - start + tau) % tau : -((start - (i * Math.PI) / 2 + tau) % tau);
    if (delta / sweep > 0 && delta / sweep < 1) t.push(delta / sweep);
  }
  return t
    .sort((a, b) => a - b)
    .map((f) => [cx + r * Math.cos(start + sweep * f), cy + r * Math.sin(start + sweep * f)]);
}
function graphic(n, transform = (p) => p) {
  const kind = n[0].split('_').at(-1);
  const point = (key) => xy(child(n, key));
  let points;
  if (kind === 'line' || kind === 'segment') points = [point('start'), point('end')];
  else if (kind === 'rect') {
    const [x, y] = point('start'),
      [u, v] = point('end');
    points = [
      [x, y],
      [u, y],
      [u, v],
      [x, v],
      [x, y],
    ];
  } else if (kind === 'circle') {
    const c = point('center'),
      e = point('end'),
      r = Math.hypot(e[0] - c[0], e[1] - c[1]);
    points = Array.from({ length: 65 }, (_, i) => [
      c[0] + r * Math.cos((tau * i) / 64),
      c[1] + r * Math.sin((tau * i) / 64),
    ]);
  } else if (kind === 'arc' && child(n, 'mid'))
    points = arcPoints(point('start'), point('mid'), point('end'));
  else if (kind === 'arc' && child(n, 'angle')) {
    // Legacy KiCad arcs store the center, a point on the arc and a signed sweep in degrees.
    const [cx, cy] = point('start'),
      [x, y] = point('end'),
      sweep = (number(value(n, 'angle')) * Math.PI) / 180;
    const at = (t) => [
      cx + (x - cx) * Math.cos(t) - (y - cy) * Math.sin(t),
      cy + (x - cx) * Math.sin(t) + (y - cy) * Math.cos(t),
    ];
    points =
      Math.abs(sweep) >= tau
        ? Array.from({ length: 65 }, (_, i) => at((sweep * i) / 64))
        : arcPoints([x, y], at(sweep / 2), at(sweep));
  } else if (kind === 'curve') {
    const controls = children(child(n, 'pts'), 'xy').map(xy);
    if (controls.length !== 4) throw Error('A KiCad Bézier curve needs four control points.');
    points = Array.from({ length: 65 }, (_, i) => {
      const t = i / 64,
        u = 1 - t;
      return [0, 1].map(
        (axis) =>
          u ** 3 * controls[0][axis] +
          3 * u * u * t * controls[1][axis] +
          3 * u * t * t * controls[2][axis] +
          t ** 3 * controls[3][axis],
      );
    });
  } else if (kind === 'poly') {
    points = children(child(n, 'pts'), 'xy').map(xy);
    if (!points.length) return null;
    points.push(points[0]);
  } else return null;
  return {
    layer: value(n, 'layer'),
    points: points.map((p) => transform(p).map(rounded)),
    width: number(value(child(n, 'stroke'), 'width', value(n, 'width', 0.15))),
    fill: ['solid', 'yes'].includes(value(n, 'fill')),
  };
}
export function bounds(points) {
  const b = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [x, y] of points) {
    b[0] = Math.min(b[0], x);
    b[1] = Math.min(b[1], y);
    b[2] = Math.max(b[2], x);
    b[3] = Math.max(b[3], y);
  }
  return Number.isFinite(b[0]) ? b.map(rounded) : null;
}
export function parseKiCad(source, name) {
  const root = parseSExpression(source.replace(/^\uFEFF/, ''),'kicad_pcb');
  const nets = new Map(children(root, 'net').map((n) => [n[1], n[2]]));
  const declaredLayers=(child(root,'layers')||[]).filter(Array.isArray).map(n=>n[1]);
  const optionalNumber=node=>{if(!node)return null;const n=Number(node[1]);return Number.isFinite(n)?n:null;};
  const globalMaskMargin=optionalNumber(child(child(root,'setup'),'pad_to_mask_clearance'));
  const copperLayers = (child(root, 'layers') || []).filter(n => Array.isArray(n) && /\.Cu$/.test(n[1])).map(n => n[1]);
  if (!copperLayers.length) copperLayers.push('F.Cu', 'B.Cu');
  const netName = (node) => {
    const net = child(node, 'net');
    if (!net) return '';
    return net[2] ?? nets.get(net[1]) ?? (/^\d+$/.test(net[1]) ? '' : net[1]);
  };
  const graphics = [],
    components = [],
    silkText = [],
    seen = new Set(),
    warnings = new Set();
  const addGraphic = (n, transform) => {
    const shape = graphic(n, transform);
    if (shape) graphics.push({ ...shape, net: netName(n) });
    else if (value(n, 'layer') === 'Edge.Cuts') throw Error('Unsupported Edge.Cuts primitive ' + n[0] + '.');
  };
  function addSilkText(node,transform=point=>point){
    const layer=value(node,'layer');
    if(!['F.SilkS','B.SilkS'].includes(layer)||node.includes('hide')||child(node,'hide')||value(child(node,'effects'),'hide')==='yes')return;
    const at=child(node,'at'),size=child(child(child(node,'effects'),'font'),'size');
    if(!at||!size||silkText.length>=20000)return;
    try{
      const label=node[0]==='gr_text'?node[1]:node[2];
      if(typeof label!=='string'||label.includes('$'+'{'))return;
      const [w,h]=xy(size),justify=child(child(node,'effects'),'justify')||[];
      if(w<=0||h<=0)return;
      silkText.push({text:label.slice(0,256),point:transform(xy(at)),angle:number(at[3]||0),size:[w,h],layer,mirror:justify.includes('mirror'),align:justify.includes('left')?'left':justify.includes('right')?'right':'center'});
    }catch{warnings.add('Invalid silkscreen text omitted.');}
  }
  for (const n of root.filter(Array.isArray)) {
    if (n[0] === 'footprint' || n[0] === 'module') {
      const property = (key) =>
        children(n, 'property').find((p) => p[1].toLowerCase() === key.toLowerCase())?.[2] ??
        children(n, 'fp_text').find((p) => p[1] === key.toLowerCase())?.[2];
      const ref = property('Reference'),
        at = child(n, 'at'),
        [x, y] = xy(at);
      const rotation = number(at[3] || 0),
        rad = (-rotation * Math.PI) / 180;
      const world = ([a, b]) => [
        x + a * Math.cos(rad) - b * Math.sin(rad),
        y + a * Math.sin(rad) + b * Math.cos(rad),
      ];
      for (const s of n.filter(Array.isArray))
        if (/^fp_(line|rect|circle|poly|arc|curve)$/.test(s[0])) addGraphic(s, world);
        else if(['fp_text','property'].includes(s[0]))addSilkText(s,world);
      if (!ref || seen.has(ref.toUpperCase()))
        throw Error('Missing or duplicate footprint reference: ' + (ref || n[1]));
      seen.add(ref.toUpperCase());
      const pads = children(n, 'pad').map((p) => {
        const place = child(p, 'at'),
          [px, py] = world(xy(place)).map(rounded);
        const [w, h] = xy(child(p, 'size'));
        if (w <= 0 || h <= 0) throw Error('Invalid pad dimensions.');
        const hole = child(p, 'drill');
        const drill = Number(hole?.[hole[1] === 'oval' ? 2 : 1]) || 0;
        return {
          pin: p[1],
          padType: p[2],
          shape: p[3],
          ...(p[3] === 'roundrect' && child(p,'roundrect_rratio') ? {roundrectRatio:number(value(p,'roundrect_rratio'))} : {}),
          x: px,
          y: py,
          w,
          h,
          angle: number(place[3] ?? 0),
          layers: child(p, 'layers')?.slice(1) || [],
          net: netName(p),
          function: value(p, 'pinfunction'),
          drill,
          drillHeight: hole?.[1] === 'oval' ? number(hole[3]) : drill,
          drillOffset: child(hole, 'offset') ? xy(child(hole, 'offset')) : [0, 0],
          solderMaskMargin:optionalNumber(child(p,'solder_mask_margin'))??optionalNumber(child(n,'solder_mask_margin'))??globalMaskMargin,
        };
      });
      const models=children(n,'model').map(model=>{
        try {
          const vector=(tag,defaults)=>{const xyz=child(child(model,tag),'xyz');return xyz?[number(xyz[1]),number(xyz[2]),number(xyz[3])]:defaults;};
          const offset=child(model,'offset')?vector('offset',[0,0,0]):vector('at',[0,0,0]).map(n=>n*25.4);
          const scale=vector('scale',[1,1,1]),rotation=vector('rotate',[0,0,0]);
          if(scale.some(n=>n===0||Math.abs(n)>100)||offset.some(n=>Math.abs(n)>1000))throw Error('Model transform exceeds preview limits.');
          return {path:model[1],offset,scale,rotation,...(model.includes('hide')||child(model,'hide')?{status:'hidden'}:{})};
        }catch{warnings.add(ref+': invalid model transform omitted.');return {path:model[1],status:'invalid'};}
      });
      components.push({
        ref,
        value: property('Value') || '',
        part: property('MPN') || property('Manufacturer Part Number') || '',
        footprint: n[1],
        x,
        y,
        rotation,
        layer: value(n, 'layer'),
        pads,
        ...(models.length?{models}:{}),
      });
    } else if (/^gr_(line|rect|circle|poly|arc|curve)$/.test(n[0]) || ['segment', 'arc'].includes(n[0]))
      addGraphic(n);
    else if (n[0] === 'via') {
      const endpoints = child(n, 'layers')?.slice(1) || ['F.Cu', 'B.Cu'];
      const first = copperLayers.indexOf(endpoints[0]), last = copperLayers.indexOf(endpoints.at(-1));
      graphics.push({
        layer: '*.Cu',
        layers: first >= 0 && last >= 0 ? copperLayers.slice(Math.min(first,last), Math.max(first,last)+1) : endpoints,
        net: netName(n),
        points: [xy(child(n, 'at'))],
        width: number(value(n, 'size')),
        drill: number(value(n, 'drill', 0)),
      });
    } else if (n[0] === 'zone') {
      for (const poly of children(n, 'filled_polygon')) {
        const points = children(child(poly, 'pts'), 'xy').map(xy);
        if (points.length)
          graphics.push({ layer: value(poly, 'layer', value(n, 'layer')), points, fill: true, width: 0, net: value(n, 'net_name', netName(n)) });
      }
    }
  }
  const edges = graphics.filter((g) => g.layer === 'Edge.Cuts');
  const box =
    bounds(edges.flatMap((e) => e.points)) ||
    bounds([...graphics.flatMap((g) => g.points), ...components.map((c) => [c.x, c.y])]);
  if (!box) throw Error('This KiCad board contains no supported geometry.');
  if (!edges.length) warnings.add('No Edge.Cuts geometry. Dimensions use artwork extents.');
  const thicknessRaw=value(child(root,'general'),'thickness',null);
  const thickness=thicknessRaw!==null&&Number.isFinite(Number(thicknessRaw))&&Number(thicknessRaw)>0?Number(thicknessRaw):null;
  const stackup=children(child(child(root,'setup'),'stackup'),'layer').map(layer=>{
    const raw=value(layer,'thickness',null);
    return {name:layer[1],type:value(layer,'type',null),material:value(layer,'material',null),
      thickness:raw!==null&&Number.isFinite(Number(raw))&&Number(raw)>=0?Number(raw):null};
  });
  return { name, format: 'kicad', bounds: box, components, graphics, silkText, copperLayers, declaredLayers, thickness, stackup, warnings: [...warnings] };
}
