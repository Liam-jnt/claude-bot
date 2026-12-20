import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { Bot } from './bot.js';
import { SimBroker } from './brokers.js';

globalThis.fetch = async () => { throw new Error('pas de réseau dans les tests'); };

function bot(open = true) {
  const b = new Bot(path.join(os.tmpdir(), `bot-test-${process.pid}-${Math.random()}.json`), new SimBroker());
  b.save = () => {};
  b.refreshNews = async () => {};
  b.refreshPrices = async () => { b.s.market.stocksOpen = open; };
  b.rank = () => {};
  Object.assign(b.s, { eurUsd: 1, startUsd: 100, cash: 64, peak: 100 });
  b.prices = { AAPL: 100, DIS: 100, MCD: 200 };
  b.s.positions = [{ sym: 'AAPL', kind: 'stock', name: 'Apple', qty: 0.36, entry: 100, cost: 36, peak: 100, last: 100 }];
  return b;
}
const syms = (b) => b.s.positions.map((p) => p.sym).sort();

test('vend ce qui n’est pas choisi et répartit tout l’argent entre les choix', async () => {
  const b = bot();
  b.setChoix([{ sym: 'DIS', why: 'a' }, { sym: 'MCD', why: 'b' }]);
  await b.cycle();
  assert.deepEqual(syms(b), ['DIS', 'MCD']);
  assert.ok(b.s.cash < 0.01);
  assert.ok(Math.abs(b.s.positions[0].cost - b.s.positions[1].cost) < 0.01);
  await b.cycle();
  assert.equal(b.s.sales.length, 1); // pas de va-et-vient au cycle suivant
});

test('bourse fermée : ne touche à rien et garde les choix', async () => {
  const b = bot(false);
  b.setChoix([{ sym: 'DIS' }]);
  await b.cycle();
  assert.deepEqual(syms(b), ['AAPL']);
  assert.equal(b.s.choix.length, 1);
});

test('un choix vendu n’est pas racheté', async () => {
  const b = bot();
  b.setChoix([{ sym: 'AAPL' }, { sym: 'DIS' }]);
  await b.manualSell('AAPL');
  await b.cycle();
  assert.deepEqual(syms(b), ['DIS']);
});

test('refusé en argent réel ou sur un placement inconnu', () => {
  const b = bot();
  assert.throws(() => b.setChoix([{ sym: 'XXXX' }]), /inconnu/);
  b.broker.real = true;
  assert.throws(() => b.setChoix([{ sym: 'DIS' }]), /fictif/);
});

test('carnet : pari jugé contre le S&P 500 après 7 jours', () => {
  const b = bot();
  b.prices.SPY = 500;
  b.addPari({ sym: 'mcd', dir: 'up', why: 'résultats solides' });
  assert.throws(() => b.addPari({ sym: 'MCD', dir: 'up', why: '' }), /pourquoi/);
  assert.throws(() => b.addPari({ sym: 'XXXX', dir: 'up', why: 'abc' }), /inconnu/);
  b.prices.MCD = 220; b.prices.SPY = 510; // +10 % contre +2 %
  assert.equal(b.view().carnet[0].verdict, null); // trop tôt
  b.s.carnet[0].t -= 8 * 24 * 3600 * 1000;
  assert.equal(b.view().carnet[0].verdict, true);
  b.s.carnet[0].dir = 'down';
  assert.equal(b.view().carnet[0].verdict, false);
});

test('courbe S&P 500 : même budget placé dans le S&P 500', () => {
  const b = bot();
  const t0 = Date.now() - 3 * 3600 * 1000;
  b.hist = { SPY: { t: [t0 / 1000 - 60, t0 / 1000 + 3600], c: [500, 550] } };
  b.s.equityHist = [{ t: t0, v: 100 }, { t: t0 + 2 * 3600 * 1000, v: 105 }];
  const [p0, p1] = b.view().equityHist;
  assert.equal(p0.spy, 100);
  assert.ok(Math.abs(p1.spy - 110) < 1e-9);
});

// Série horaire de 70 jours qui va de `a` à `b`.
function serie(a, b) {
  const n = 70 * 24, t0 = Math.floor(Date.now() / 1000) - n * 3600;
  const t = [], c = [];
  for (let i = 0; i < n; i++) { t.push(t0 + i * 3600); c.push(a + ((b - a) * i) / (n - 1) * (1 + 0.002 * Math.sin(i))); }
  return { 1: { t, c } };
}

test('rotation : remplace un placement qui baisse par celui qui monte, après 5 jours', async () => {
  const b = bot();
  b.series = { DIS: serie(80, 100), AAPL: serie(130, 100), MCD: serie(200, 200.1) };
  b.setSettings({ rotation: true, maxPositions: 1 });
  b.s.positions[0].openedAt = Date.now() - 24 * 3600 * 1000; // acheté hier : gardé
  await b.cycle();
  assert.deepEqual(syms(b), ['AAPL']);
  b.s.positions[0].openedAt = Date.now() - 6 * 24 * 3600 * 1000;
  await b.cycle();
  assert.deepEqual(syms(b), ['DIS']);
  assert.match(b.s.sales[0].reason, /rotation/);
  await b.cycle();
  assert.equal(b.s.sales.length, 1); // pas d'aller-retour
});

test('rotation refusée en argent réel', () => {
  const b = bot();
  b.broker.real = true;
  assert.throws(() => b.setSettings({ rotation: true }), /fictif/);
});
