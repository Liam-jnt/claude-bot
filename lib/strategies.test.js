import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluate } from './strategies.js';

// Un achat toutes les 2 bougies, vendu à la bougie suivante avec le gain demandé.
const note = (gains) => {
  const c = [100];
  for (const g of gains) c.push(100 * (1 + g), 100);
  return evaluate({ entry: (_, i) => i % 2 === 1 }, { c: [100, ...c], h: [100, ...c], l: [100, ...c] }, 0, 1, 0.9, 1);
};

test('refuse une stratégie gagnante testée sur trop peu d’achats', () => {
  const r = note(Array(9).fill(0.05));
  assert.equal(r.n, 9);
  assert.equal(r.valid, false);
});

test('refuse un gain plus petit que sa marge d’erreur', () => {
  const r = note([0.3, -0.2, 0.3, -0.2, 0.3, -0.2, 0.3, -0.2, 0.3, -0.2]);
  assert.ok(r.mean > 0 && r.mean < r.margin);
  assert.equal(r.valid, false);
});

test('accepte un gain net de la marge sur 10 achats', () => {
  const r = note([0.05, 0.04, 0.05, 0.04, 0.05, 0.04, 0.05, 0.04, 0.05, 0.04]);
  assert.equal(r.n, 10);
  assert.equal(r.valid, true);
});
