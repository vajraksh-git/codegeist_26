const round = (n) => Math.round(n * 10000) / 10000;
function pinMap(c) {
  const pins = new Map();
  for (const p of c.pads.filter((p) => p.pin)) {
    if (!pins.has(p.pin)) pins.set(p.pin, new Set());
    pins.get(p.pin).add([p.net, p.function].filter(Boolean).join(' / ') || '(unconnected)');
  }
  return new Map([...pins].map(([k, v]) => [k, [...v].sort().join(', ')]));
}
function outline(board) {
  // Canonical undirected segments tolerate primitive ordering, path reversal and rectangle vs four lines.
  const segments = new Set();
  for (const g of board.graphics.filter((g) => g.layer === 'Edge.Cuts')) {
    for (let i = 1; i < g.points.length; i++) {
      const pair = g.points
        .slice(i - 1, i + 1)
        .map((p) => p.map(round).join(','))
        .sort();
      if (pair[0] !== pair[1]) segments.add(pair.join('/'));
    }
  }
  return [...segments].sort();
}
export function diffBoards(a, b) {
  if (!a || !b || a.format !== 'kicad' || b.format !== 'kicad') return [];
  const map = (board) => new Map(board.components.map((c) => [c.ref, c]));
  const old = map(a),
    next = map(b),
    changes = [];
  const add = (
    type,
    ref,
    field,
    before,
    after,
    kind = type === 'POSITION' || type === 'ORIENTATION' ? 'moved' : 'modified',
  ) => changes.push({ type, ref, field, before, after, kind });
  for (const ref of [...new Set([...old.keys(), ...next.keys()])].sort((a, b) =>
    a.localeCompare(b, 'en', { numeric: true }),
  )) {
    const x = old.get(ref),
      y = next.get(ref);
    if (!x || !y) {
      add(
        'COMPONENT',
        ref,
        'Component',
        x?.value ?? 'Absent',
        y?.value ?? 'Absent',
        x ? 'removed' : 'added',
      );
      continue;
    }
    for (const field of ['value', 'part', 'footprint'])
      if (x[field] !== y[field]) add(field.toUpperCase(), ref, field, x[field], y[field]);
    {
      const u = pinMap(x),
        v = pinMap(y);
      for (const pin of [...new Set([...u.keys(), ...v.keys()])].sort((a, b) =>
        a.localeCompare(b, 'en', { numeric: true }),
      )) {
        if (u.get(pin) !== v.get(pin))
          add('CONNECTION', ref, 'Pin ' + pin, u.get(pin) ?? 'Absent', v.get(pin) ?? 'Absent');
      }
    }
    {
      const movement = round(Math.hypot(x.x - y.x, x.y - y.y));
      if (movement)
        add(
          'POSITION',
          ref,
          'Position · ' + movement + ' mm',
          [x.x, x.y].join(', '),
          [y.x, y.y].join(', '),
        );
      if ((x.rotation - y.rotation) % 360 || x.layer !== y.layer)
        add('ORIENTATION', ref, 'Orientation', x.rotation + '° ' + x.layer, y.rotation + '° ' + y.layer);
    }
  }
  const beforeEdges = new Set(outline(a)),
    afterEdges = new Set(outline(b));
  const removed = [...beforeEdges].filter((e) => !afterEdges.has(e)),
    added = [...afterEdges].filter((e) => !beforeEdges.has(e));
  if (removed.length || added.length) {
    const evidence = (edges) =>
      edges.length
        ? edges.length + ' segments · ' + edges[0].replace('/', ' → ') + ' mm'
        : 'No changed segments';
    add('OUTLINE', 'BOARD', 'Edge.Cuts geometry', evidence(removed), evidence(added));
  }
  return changes;
}
export function adfText(node) {
  if (typeof node === 'string') return node;
  if (!node) return '';
  if (node.type === 'text') return node.text || '';
  return (node.content || []).map(adfText).join(node.type === 'paragraph' ? '' : ' ');
}
export function boardSummary(board, pins) {
  const [x, y, u, v] = board.bounds;
  const bom = new Map();
  for (const c of board.components) {
    const key = JSON.stringify([c.value, c.footprint, c.part]);
    if (!bom.has(key)) bom.set(key, { value: c.value, footprint: c.footprint, part: c.part, refs: [] });
    bom.get(key).refs.push(c.ref);
  }
  return {
    name: board.name,
    format: board.format,
    widthMm: round(u - x),
    heightMm: round(v - y),
    componentCount: board.components.length,
    bom: [...bom.values()].map((row) => ({ ...row, quantity: row.refs.length })),
    openPins: pins.filter((p) => !p.resolved),
  };
}
