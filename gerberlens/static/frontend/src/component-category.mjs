const categories = {
  U: 'IC / Chip',
  J: 'Connector',
  H: 'Mounting hole',
  Q: 'Transistor / MOSFET',
  R: 'Resistor',
  C: 'Capacitor',
  L: 'Inductor',
  D: 'Diode',
  F: 'Fuse',
  SW: 'Switch',
  TP: 'Test point',
  Y: 'Crystal',
};

export function componentCategory(reference) {
  const prefix = /^([A-Z]+)\d/i.exec(reference)?.[1].toUpperCase();
  return categories[prefix];
}
