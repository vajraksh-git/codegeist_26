import { componentCategory } from './component-category.mjs';

const PREFIXES = {
  p: 1e-12,
  n: 1e-9,
  u: 1e-6,
  'µ': 1e-6,
  'μ': 1e-6,
  m: 1e-3,
  k: 1e3,
  meg: 1e6,
  g: 1e9,
};

const QUANTITY_BY_UNIT = {
  f: 'capacitance',
  farad: 'capacitance',
  farads: 'capacitance',
  h: 'inductance',
  henry: 'inductance',
  henries: 'inductance',
  r: 'resistance',
  'ω': 'resistance',
  'Ω': 'resistance',
  ohm: 'resistance',
  ohms: 'resistance',
  hz: 'frequency',
  v: 'voltage',
  a: 'current',
};

function multiplierFor(prefix, hasUnit) {
  if (!prefix) return 1;
  if (prefix === 'M') return 1e6;
  if (prefix === 'm') return hasUnit ? 1e-3 : null;
  return PREFIXES[prefix.toLowerCase()] ?? null;
}

/**
 * Parse an electronic component value (e.g. `100nF`, `0.1 uF`, `4k7`, `4.7k`, `1000`)
 * into a canonical base-SI representation for deterministic equivalence matching.
 */
export function parseElectricalValue(raw) {
  const text = String(raw || '').trim().replace(/\s+/g, '');
  if (!text) return null;

  // RKM / IEC notation such as 4k7, 4R7, 2M2, 100n, 1n5 (optional trailing unit).
  const rkm = /^(\d+)(meg|[pnuµμmkMrR])(\d+)?(farads?|henries|henry|ohms?|hz|[fhvaωΩ])?$/i.exec(text);
  if (rkm && (rkm[3] !== undefined || !/^[rR]$/.test(rkm[2]) || rkm[4])) {
    const [, whole, sym, frac, unitRaw] = rkm;
    const isR = sym === 'r' || sym === 'R';
    const num = Number(frac !== undefined ? `${whole}.${frac}` : whole);
    if (!Number.isFinite(num)) return null;
    const unitKey = (unitRaw || (isR ? 'r' : '')).toLowerCase();
    const quantity = unitKey ? QUANTITY_BY_UNIT[unitKey] : null;
    const mult = isR ? 1 : multiplierFor(sym, !!unitRaw);
    if (mult === null) return null;
    return {
      value: num * mult,
      quantity: quantity || (sym.toLowerCase() === 'k' || sym === 'M' || sym.toLowerCase() === 'meg' ? 'resistance_or_number' : 'prefixed'),
    };
  }

  // Standard numeric value with optional SI prefix and unit: 0.1uF, 100nF, 4.7k, 1000, 10MHz.
  const std = /^(\d+(?:\.\d+)?)(meg|[pnuµμmkM])?(farads?|henries|henry|ohms?|hz|[fhvaωΩ])?$/i.exec(text);
  if (!std) return null;
  const [, digits, prefix, unitRaw] = std;
  const num = Number(digits);
  if (!Number.isFinite(num)) return null;
  const unitKey = (unitRaw || '').toLowerCase();
  const mult = multiplierFor(prefix, !!unitRaw);
  if (mult === null) return null;
  const quantity = unitKey
    ? QUANTITY_BY_UNIT[unitKey]
    : prefix
      ? (prefix.toLowerCase() === 'k' || prefix === 'M' || prefix.toLowerCase() === 'meg' ? 'resistance_or_number' : 'prefixed')
      : 'number';
  return { value: num * mult, quantity };
}

function quantitiesCompatible(a, b) {
  if (a === b) return true;
  const pair = [a, b].sort().join(':');
  return (
    pair === 'capacitance:prefixed' ||
    pair === 'inductance:prefixed' ||
    pair === 'number:resistance' ||
    pair === 'number:resistance_or_number' ||
    pair === 'prefixed:resistance' ||
    pair === 'resistance:resistance_or_number'
  );
}

export function valuesEquivalent(a, b) {
  const parsedA = parseElectricalValue(a);
  const parsedB = parseElectricalValue(b);
  if (!parsedA || !parsedB || !quantitiesCompatible(parsedA.quantity, parsedB.quantity)) return false;
  const scale = Math.max(1e-15, Math.abs(parsedA.value), Math.abs(parsedB.value));
  return Math.abs(parsedA.value - parsedB.value) <= scale * 1e-6;
}

const norm = (value) => String(value || '').trim().toLowerCase().replace(/\s+/g, ' ');
const compact = (value) => norm(value).replace(/\s+/g, '');

function matchesText(fieldValue, queryNorm, queryCompact) {
  const normalized = norm(fieldValue);
  if (!normalized) return false;
  return normalized.includes(queryNorm) || compact(fieldValue).includes(queryCompact);
}

/**
 * Unified "Find on board" search across component reference, type, value (with
 * electrical unit normalization), footprint/package, part identifier, and net names.
 */
export function searchBoard(board, rawQuery) {
  if (!board) return { empty: true, gerberOnly: false, query: '', components: [], nets: [], total: 0 };
  if (board.format === 'gerber') {
    return {
      empty: false,
      gerberOnly: true,
      query: String(rawQuery || '').trim(),
      components: [],
      nets: [],
      total: 0,
      message: 'Component and net metadata are unavailable for Gerber-only files.',
    };
  }
  const queryNorm = norm(rawQuery);
  if (!queryNorm) return { empty: true, gerberOnly: false, query: '', components: [], nets: [], total: 0 };
  const queryCompact = compact(rawQuery);
  const tokens = queryNorm.split(' ').filter(Boolean);
  const queryValue = parseElectricalValue(rawQuery);

  const components = [];
  const netRefs = new Map();

  for (const c of board.components || []) {
    const type = componentCategory(c.ref) || '';
    const padNets = [...new Set((c.pads || []).map((p) => p.net).filter(Boolean))];
    for (const n of padNets) {
      if (!netRefs.has(n)) netRefs.set(n, []);
      netRefs.get(n).push(c.ref);
    }

    const matchedFields = [];
    if (matchesText(c.ref, queryNorm, queryCompact)) matchedFields.push('Ref');
    if (type && matchesText(type, queryNorm, queryCompact)) matchedFields.push('Type');
    if (matchesText(c.value, queryNorm, queryCompact) || (queryValue && valuesEquivalent(c.value, rawQuery))) {
      matchedFields.push('Value');
    }
    if (matchesText(c.footprint, queryNorm, queryCompact)) matchedFields.push('Footprint');
    if (matchesText(c.part, queryNorm, queryCompact)) matchedFields.push('Part');
    const matchedNets = padNets.filter((n) => matchesText(n, queryNorm, queryCompact));
    if (matchedNets.length) matchedFields.push('Net');

    if (!matchedFields.length && tokens.length > 1) {
      const haystack = norm([c.ref, type, c.value, c.footprint, c.part, ...padNets].join(' '));
      if (tokens.every((token) => haystack.includes(token))) matchedFields.push('Combined');
    }

    if (matchedFields.length) {
      components.push({
        ref: c.ref,
        value: c.value,
        footprint: c.footprint,
        part: c.part,
        category: type,
        matchedFields,
        matchedNets,
      });
    }
  }

  for (const g of board.graphics || []) {
    if (g.net && !netRefs.has(g.net)) netRefs.set(g.net, []);
  }

  const nets = [...netRefs.entries()]
    .filter(([netName]) => matchesText(netName, queryNorm, queryCompact))
    .map(([netName, refs]) => ({ net: netName, refs }))
    .sort((a, b) => a.net.localeCompare(b.net, 'en', { numeric: true }));

  return {
    empty: false,
    gerberOnly: false,
    query: String(rawQuery || '').trim(),
    components,
    nets,
    total: components.length + nets.length,
  };
}
