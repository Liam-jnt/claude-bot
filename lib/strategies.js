import { ema, rsi, bollinger, sma } from './indicators.js';

// Prépare une série de bougies (t,o,h,l,c,v) avec ses indicateurs.
export function prep(s) {
  return {
    ...s,
    ema20: ema(s.c, 20),
    ema50: ema(s.c, 50),
    ema100: ema(s.c, 100),
    rsi14: rsi(s.c, 14),
    rsi7: rsi(s.c, 7),
    bb: bollinger(s.c, 20, 2),
    vavg: sma(s.v, 20),
  };
}

const ok = (...xs) => xs.every((x) => x !== null && x !== undefined && !Number.isNaN(x));

// tfs = unités de temps testées, en heures. tp / sl = objectif de gain / perte max.
// maxBars = nombre de bougies maximum avant de revendre.
export const STRATEGIES = [
  {
    id: 'calme', name: 'Départ après calme', color: '#ec4899', icon: '∿',
    desc: 'achète quand le prix sort par le haut après une période très calme',
    tfs: [4], tp: 0.06, sl: 0.03, maxBars: 12,
    entry(d, i) {
      if (i < 61) return false;
      const w = d.bb.width.slice(i - 60, i).filter((x) => x !== null).sort((a, b) => a - b);
      if (w.length < 40) return false;
      const q20 = w[Math.floor(w.length * 0.2)];
      const recent = Math.min(...d.bb.width.slice(i - 6, i));
      return ok(d.bb.up[i], d.bb.up[i - 1]) && recent <= q20 && d.c[i] > d.bb.up[i] && d.c[i - 1] <= d.bb.up[i - 1];
    },
  },
  {
    id: 'tendance', name: 'Suivi de tendance', color: '#f59e0b', icon: '↗',
    desc: 'achète quand la moyenne courte passe au-dessus de la longue',
    tfs: [1, 2, 4], tp: 0.08, sl: 0.04, maxBars: 30,
    entry(d, i) {
      return i > 51 && ok(d.ema20[i - 1], d.ema50[i - 1], d.rsi14[i]) &&
        d.ema20[i - 1] <= d.ema50[i - 1] && d.ema20[i] > d.ema50[i] && d.rsi14[i] > 50;
    },
  },
  {
    id: 'bande', name: 'Rebond sur bande basse', color: '#2dd4bf', icon: '✓',
    desc: 'achète quand le prix repasse au-dessus de la bande basse',
    tfs: [2, 4], tp: 0.04, sl: 0.03, maxBars: 12,
    entry(d, i) {
      return i > 21 && ok(d.bb.lo[i - 1], d.rsi14[i]) &&
        d.c[i - 1] < d.bb.lo[i - 1] && d.c[i] > d.bb.lo[i] && d.rsi14[i] < 40;
    },
  },
  {
    id: 'creux', name: 'Achat des creux', color: '#c026d3', icon: '∨',
    desc: 'achète quand le RSI ressort de la zone de survente',
    tfs: [2], tp: 0.05, sl: 0.04, maxBars: 15,
    entry(d, i) {
      return i > 101 && ok(d.rsi14[i - 1], d.ema100[i]) &&
        d.rsi14[i - 1] < 30 && d.rsi14[i] >= 30 && d.c[i] > d.ema100[i] * 0.9;
    },
  },
  {
    id: 'cassure', name: 'Cassure de plus haut', color: '#3b82f6', icon: '⇉',
    desc: 'achète quand le prix casse son plus haut des 20 dernières bougies',
    tfs: [4], tp: 0.07, sl: 0.035, maxBars: 20,
    entry(d, i) {
      if (i < 21 || !ok(d.vavg[i - 1])) return false;
      const hh = Math.max(...d.h.slice(i - 20, i));
      return d.c[i] > hh && d.v[i] > 1.5 * d.vavg[i - 1];
    },
  },
  {
    id: 'rapide', name: 'Rebond rapide', color: '#a3a635', icon: 'ϟ',
    desc: 'court terme : petit rebond, objectif de gain rapide',
    tfs: [1], tp: 0.025, sl: 0.02, maxBars: 8,
    entry(d, i) {
      return i > 10 && ok(d.rsi7[i - 1]) && d.rsi7[i - 1] < 20 && d.c[i] > d.o[i];
    },
  },
  {
    id: 'elan', name: 'Élan + volume', color: '#c2410c', icon: '▮',
    desc: 'court terme : départ avec gros volume, objectif de gain rapide',
    tfs: [1], tp: 0.03, sl: 0.02, maxBars: 10,
    entry(d, i) {
      return i > 51 && ok(d.vavg[i - 1], d.ema50[i]) &&
        d.v[i] > 2.5 * d.vavg[i - 1] && (d.c[i] - d.o[i]) / d.o[i] > 0.015 && d.c[i] > d.ema50[i];
    },
  },
];

// Test sur l'historique : entrée à la clôture du signal, sortie à l'objectif,
// au stop (le stop est compté en premier, par prudence) ou après maxBars.
export function backtest(st, d, fee) {
  const trades = [];
  for (let i = 1; i < d.c.length - 1; i++) {
    if (!st.entry(d, i)) continue;
    const e = d.c[i];
    let exit = null, j = i + 1;
    for (; j < d.c.length && j <= i + st.maxBars; j++) {
      if (d.l[j] <= e * (1 - st.sl)) { exit = e * (1 - st.sl); break; }
      if (d.h[j] >= e * (1 + st.tp)) { exit = e * (1 + st.tp); break; }
    }
    if (exit === null) { j = Math.min(i + st.maxBars, d.c.length - 1); exit = d.c[j]; }
    trades.push((exit / e) * (1 - fee) * (1 - fee) - 1);
    i = j;
  }
  const n = trades.length;
  const wins = trades.filter((x) => x > 0).length;
  const total = trades.reduce((a, x) => a * (1 + x), 1) - 1;
  return { n, winRate: n ? wins / n : 0, total, valid: n >= 3 && total > 0 && wins / n >= 0.45 };
}

// En dessous, un bon résultat peut n’être que de la chance.
export const MIN_TRADES = 10;

// Test sur l'historique avec les règles réelles du bot : on achète au signal, on laisse courir,
// on revend quand le prix retombe de `trail` (20 %) sous son plus haut depuis l'achat,
// ou au bout de `horizonH` heures (pour pouvoir mesurer, même sans chute).
// Renvoie le gain moyen par trade et sa marge d'erreur (intervalle de confiance à 95 %).
export function evaluate(st, d, fee, tf, trail = 0.2, horizonH = 120) {
  const maxBars = Math.max(1, Math.round(horizonH / tf));
  const trades = [];
  for (let i = 1; i < d.c.length - 1; i++) {
    if (!st.entry(d, i)) continue;
    const e = d.c[i];
    let peak = e, exit = null, j = i + 1;
    for (; j < d.c.length && j <= i + maxBars; j++) {
      const stop = peak * (1 - trail);
      if (d.l[j] <= stop) { exit = stop; break; }
      peak = Math.max(peak, d.h[j]);
    }
    if (exit === null) { j = Math.min(i + maxBars, d.c.length - 1); exit = d.c[j]; }
    trades.push((exit / e) * (1 - fee) * (1 - fee) - 1);
    i = j;
  }
  const n = trades.length;
  const mean = n ? trades.reduce((a, x) => a + x, 0) / n : 0;
  const sd = n > 1 ? Math.sqrt(trades.reduce((a, x) => a + (x - mean) ** 2, 0) / (n - 1)) : 0;
  const margin = n > 1 ? (1.96 * sd) / Math.sqrt(n) : Infinity;
  const winRate = n ? trades.filter((x) => x > 0).length / n : 0;
  return { n, mean, sd, margin, winRate, valid: n >= MIN_TRADES && mean > margin && winRate >= 0.5 };
}
