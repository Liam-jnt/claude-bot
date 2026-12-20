import fs from 'node:fs';
import path from 'node:path';
import * as data from './data.js';
import { STRATEGIES, prep, evaluate } from './strategies.js';
import { ASSETS, bySym, FEES, assetsIn, setCryptoUniverse } from './assets.js';

// ---------- Réglages fixes (les réglages modifiables sont dans state.settings) ----------
export const CONFIG = {
  cycleMinutes: 5,
  whalesEveryMinutes: 60,
  backtestEveryHours: 6,
  horizonHours: 120,        // durée de mesure dans les tests sur l'historique
  cooldownHours: 24,        // après une vente, pas de rachat du même placement pendant 24 h
  coinPauseHours: 6,
  marketPauseHours: 2,
  minOrderUsd: 5,
  rotationMinDays: 5,      // rotation : un placement est gardé au moins 5 jours avant d'être remplacé

  cryptoCount: 80,         // nombre de cryptos suivies (les plus échangées sur Coinbase)
};

const DEFAULT_SETTINGS = { maxPositions: 3, trailing: 0.20, kill: 0.30, crypto: true, stocks: true, rotation: false };

const BAD_WORDS = [
  'hack', 'exploit', 'piratage', 'piraté', 'faille', 'crash', 'effondre', 'plonge', 'plunge', 'tumble', 'sink',
  'lawsuit', ' sues ', 'poursuit', ' ban ', 'banned', 'interdit', 'interdiction', 'delist', 'probe', 'investigation',
  'insolv', 'bankrupt', 'faillite', 'fraud', 'fraude', 'arnaque', 'scam', 'rug pull', 'depeg', 'recall', 'downgrade',
  'liquidations', 'sell-off', 'selloff', 'krach', 'frozen', 'seized', 'saisi', 'misses estimates', 'cuts guidance',
];
const MARKET_WORDS = ['crypto market', 'marché crypto', 'marché des cryptos', 'cryptos', 'altcoins', 'stock market', 'wall street', ' sec ', ' fed ', 'recession', 'récession'];
const TRUMP_BAD = ['tariff', 'tarif', ' war ', 'guerre', 'sanction', 'crash', ' ban ', 'shutdown', 'default'];
const has = (text, words) => {
  const t = ' ' + text.toLowerCase().replace(/[.,;:!?«»"“”()]/g, ' ') + ' ';
  return words.some((w) => t.includes(w));
};

const H = 3600 * 1000;
const pct = (x, d = 1) => `${x >= 0 ? '+' : ''}${(x * 100).toFixed(d).replace('.', ',')} %`;
const usd = (n) => (n >= 100 ? n.toFixed(2) : n >= 1 ? n.toFixed(3) : n.toPrecision(4));

function defaultState(mode) {
  return {
    version: 2, mode, startedAt: Date.now(), budgetEur: 100, eurUsd: null, startUsd: 0, cash: 0,
    positions: [], choix: [], carnet: [], sales: [], autoBuy: true, halted: false, haltReason: null, liveArmed: false,
    peak: 0, equityHist: [], log: [], ranking: [], lastBacktest: 0, settings: { ...DEFAULT_SETTINGS },
    market: { fng: null, stocksOpen: false, assets: {} }, broker: null,
    news: [], trump: [], whales: null, whalesAt: 0,
    pauses: { assets: {}, all: 0, allReason: null }, cooldown: {}, seen: {}, pending: {},
    lastCycle: 0, lastError: null, stats: { newsRead: 0, trumpRead: 0, alerts: 0 },
  };
}

export class Bot {
  constructor(file, broker) {
    this.file = file;
    this.broker = broker;
    this.prices = {};
    this.series = {};
    this.running = false;
    let s;
    try { s = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { s = null; }
    if (s && s.mode === broker.id) this.s = { ...defaultState(broker.id), ...s, settings: { ...DEFAULT_SETTINGS, ...s.settings } };
    else {
      this.s = defaultState(broker.id);
      if (s) this.log('reglage', `Nouveau mode « ${broker.label} » : le suivi repart de zéro.`);
    }
    // Coinbase en vrai : frais « taker » des petits comptes, pour que les notes soient honnêtes.
    if (broker.parts?.crypto?.id === 'coinbase') FEES.crypto = 0.012;
    // En argent réel, le bot ne passe aucun ordre tant que tu ne l'as pas armé dans l'appli.
    if (!broker.real) this.s.liveArmed = false;
  }

  save() {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    fs.writeFileSync(this.file, JSON.stringify(this.s));
  }

  log(type, msg) {
    this.s.log.unshift({ t: Date.now(), type, msg });
    this.s.log = this.s.log.slice(0, 400);
  }

  equity() {
    return this.s.cash + this.s.positions.reduce((a, p) => a + p.qty * (this.prices[p.sym] ?? p.last ?? p.entry), 0);
  }

  canPlaceOrders() { return !this.broker.real || this.s.liveArmed; }

  // ---------- Actions de l'utilisateur ----------
  setBudget(eur) {
    if (!(eur >= 10 && eur <= 1000000)) throw new Error('Budget invalide (minimum 10 €)');
    if (this.s.positions.length) throw new Error('Vends d’abord les placements en cours pour changer le budget');
    if (!this.s.eurUsd) throw new Error('Taux €→$ pas encore chargé, réessaie dans un instant');
    const s = this.s;
    s.budgetEur = eur;
    s.cash = eur * s.eurUsd;
    s.startUsd = s.cash;
    s.peak = s.cash;
    s.sales = [];
    s.equityHist = [{ t: Date.now(), v: s.cash }];
    s.startedAt = Date.now();
    s.halted = false; s.haltReason = null;
    this.log('budget', `Budget du bot : ${eur} € ≈ ${s.cash.toFixed(2)} $. Le bot n’utilisera jamais plus que ça.`);
    this.save();
  }

  setSettings(x) {
    const st = this.s.settings;
    if (x.maxPositions !== undefined) { const v = Math.round(Number(x.maxPositions)); if (v < 1 || v > 6) throw new Error('Entre 1 et 6 placements'); st.maxPositions = v; }
    if (x.trailing !== undefined) { const v = Number(x.trailing); if (!(v >= 0.05 && v <= 0.5)) throw new Error('Chute max entre 5 et 50 %'); st.trailing = v; this.s.lastBacktest = 0; }
    if (x.kill !== undefined) { const v = Number(x.kill); if (!(v >= 0.1 && v <= 0.8)) throw new Error('Arrêt total entre 10 et 80 %'); st.kill = v; }
    if (x.crypto !== undefined) st.crypto = !!x.crypto;
    if (x.stocks !== undefined) st.stocks = !!x.stocks;
    if (x.rotation !== undefined) {
      if (x.rotation && this.broker.real) throw new Error('Rotation : argent fictif uniquement');
      st.rotation = !!x.rotation;
      if (st.rotation) this.s.choix = []; // la rotation remplace les choix de Claude
    }
    if (!st.crypto && !st.stocks) { st.crypto = true; throw new Error('Garde au moins les cryptos ou la bourse'); }
    this.log('reglage', `Réglages : ${st.maxPositions} placements max, vente à −${Math.round(st.trailing * 100)} % du plus haut, arrêt total à −${Math.round(st.kill * 100)} %, ${[st.crypto && 'cryptos', st.stocks && 'bourse'].filter(Boolean).join(' + ')}`);
    this.save();
  }

  setAutoBuy(on) { this.s.autoBuy = !!on; this.log('reglage', on ? 'Achats auto activés' : 'Achats auto coupés'); this.save(); }

  armLive(phrase) {
    if (!this.broker.real) throw new Error('Pas en mode argent réel');
    if (String(phrase).trim().toUpperCase() !== 'J’ACCEPTE DE PERDRE CET ARGENT' && String(phrase).trim().toUpperCase() !== "J'ACCEPTE DE PERDRE CET ARGENT") {
      throw new Error('Phrase incorrecte');
    }
    this.s.liveArmed = true;
    this.log('reglage', `ARGENT RÉEL ARMÉ : le bot peut maintenant passer de vrais ordres, dans la limite de ${this.s.budgetEur} €.`);
    this.save();
  }
  disarm() { this.s.liveArmed = false; this.log('reglage', 'Argent réel désarmé : plus aucun ordre ne sera passé.'); this.save(); }

  resume() { this.s.halted = false; this.s.haltReason = null; this.s.peak = this.equity(); this.log('reglage', 'Bot relancé après l’arrêt total'); this.save(); }
  reset() {
    if (this.s.positions.length) throw new Error('Vends d’abord les placements en cours');
    const keep = { eurUsd: this.s.eurUsd, settings: this.s.settings, budgetEur: this.s.budgetEur, liveArmed: false };
    this.s = { ...defaultState(this.broker.id), ...keep };
    this.setBudget(keep.budgetEur);
  }
  // Portefeuille choisi par Claude, en argent fictif seulement : [{ sym, why }]. Vide = le bot redécide seul.
  setChoix(list) {
    if (this.broker.real) throw new Error('Choix de Claude : argent fictif uniquement');
    if (!Array.isArray(list) || list.length > 6) throw new Error('Entre 0 et 6 placements');
    const choix = list.map((c) => ({ sym: String(c.sym), why: String(c.why || 'Choix de Claude').slice(0, 300) }));
    const bad = choix.find((c) => !bySym[c.sym]);
    if (bad) throw new Error('Placement inconnu : ' + bad.sym);
    if (new Set(choix.map((c) => c.sym)).size !== choix.length) throw new Error('Placement en double');
    this.s.choix = choix;
    if (choix.length) this.s.settings.maxPositions = choix.length;
    this.log('reglage', choix.length ? `Choix de Claude (argent fictif) : ${choix.map((c) => bySym[c.sym].name).join(', ')}.` : 'Choix de Claude retirés : le bot redécide seul.');
    this.save();
  }
  // Carnet d'entraînement : un pari (monte / baisse) sur un placement, jugé contre le S&P 500 après 7 jours.
  addPari(x) {
    const a = bySym[String(x?.sym || '').toUpperCase()];
    if (!a) throw new Error('Placement inconnu');
    if (!['up', 'down'].includes(x.dir)) throw new Error('Choisis monte ou baisse');
    const why = String(x.why || '').trim().slice(0, 300);
    if (why.length < 3) throw new Error('Écris pourquoi tu fais ce pari');
    const p0 = this.prices[a.sym], spy0 = this.prices.SPY;
    if (!p0 || !spy0) throw new Error('Prix pas encore chargés, réessaie dans un instant');
    this.s.carnet.unshift({ t: Date.now(), sym: a.sym, name: a.name, kind: a.kind, dir: x.dir, why, p0, spy0 });
    this.s.carnet = this.s.carnet.slice(0, 100);
    this.save();
  }
  delPari(t) { this.s.carnet = this.s.carnet.filter((p) => p.t !== Number(t)); this.save(); }

  // Prix du S&P 500 (ETF SPY) à un instant donné, d'après l'historique 1 h (temps en secondes).
  spyAt(ms) {
    const h = this.hist?.SPY;
    if (!h?.t.length || ms < h.t[0] * 1000) return null;
    let lo = 0, hi = h.t.length - 1;
    while (lo < hi) { const m = (lo + hi + 1) >> 1; if (h.t[m] * 1000 <= ms) lo = m; else hi = m - 1; }
    return h.c[lo];
  }

  async manualSell(sym) {
    const p = this.s.positions.find((x) => x.sym === sym);
    if (!p) throw new Error('Pas de placement sur ' + sym);
    await this.sell(p, 'vente manuelle');
    this.save();
  }

  // ---------- Ordres ----------
  async buy(asset, cand) {
    const s = this.s;
    const slots = s.settings.maxPositions - s.positions.length;
    const amount = Math.min(s.cash, s.cash / Math.max(1, slots));
    if (amount < CONFIG.minOrderUsd) { this.log('attente', `Pas assez d’argent libre pour acheter ${asset.name} (${amount.toFixed(2)} $).`); return false; }
    if (!this.canPlaceOrders()) {
      this.log('attente', `Signal d’achat sur ${asset.name}, mais l’argent réel n’est pas armé : aucun ordre passé.`);
      return false;
    }
    try {
      const price = this.prices[asset.sym];
      const f = await this.broker.buy(asset, amount, price);
      s.cash -= amount;
      s.positions.push({
        sym: asset.sym, kind: asset.kind, name: asset.name, strategy: cand.strategy, strategyName: cand.strategyName, tf: cand.tf,
        qty: f.qty, entry: f.price, cost: amount, openedAt: Date.now(), peak: f.price, last: f.price,
        why: cand.why ?? `${cand.strategyName} (${cand.tf}H) a donné un signal. Sur l’historique : ${pct(cand.mean)} en moyenne par achat ± ${(cand.margin * 100).toFixed(1).replace('.', ',')} %, ${cand.n} achats, ${Math.round(cand.winRate * 100)} % gagnants.`,
      });
      this.log('achat', `ACHAT ${asset.name} : ${amount.toFixed(2)} $ à ${usd(f.price)} $. Raison : ${cand.why ?? `${cand.strategyName} (${cand.tf}H), note ${pct(cand.mean)} ± ${(cand.margin * 100).toFixed(1).replace('.', ',')} %.`}`);
      await this.guard(s.positions.at(-1), asset);
      return true;
    } catch (e) {
      this.log('erreur', `Achat ${asset.name} refusé : ${e.message}`);
      return false;
    }
  }

  // Note une vente (par le bot ou par l'ordre de sécurité du courtier).
  recordSale(p, f, reason) {
    const s = this.s;
    const pnl = f.proceeds - p.cost;
    s.cash += f.proceeds;
    s.positions = s.positions.filter((x) => x !== p);
    delete s.pending[p.sym];
    s.choix = s.choix.filter((c) => c.sym !== p.sym); // sinon il serait racheté après le délai
    s.cooldown[p.sym] = Date.now() + CONFIG.cooldownHours * H;
    s.sales.unshift({ sym: p.sym, name: p.name, kind: p.kind, strategyName: p.strategyName, entry: p.entry, exit: f.price, cost: p.cost, pnl, reason, t: Date.now(), openedAt: p.openedAt });
    s.sales = s.sales.slice(0, 300);
    this.log('vente', `VENTE ${p.name} (${reason}) : ${pnl >= 0 ? '+' : ''}${pnl.toFixed(2)} $ (${pct(pnl / p.cost)}). ${f.proceeds.toFixed(2)} $ reviennent dans le budget pour être réinvestis.`);
  }

  async sell(p, reason) {
    const asset = bySym[p.sym] || { sym: p.sym, kind: p.kind, name: p.name };
    try {
      let extra = 0;
      if (p.guard && this.broker.unprotect) {
        // On retire d'abord l'ordre de sécurité, sinon les cryptos sont bloquées chez le courtier.
        const g = await this.broker.unprotect(p.guard, asset);
        p.guard = null;
        if (g?.qty) {
          if (g.done || g.qty >= p.qty * 0.999) { this.recordSale(p, g, 'ordre de sécurité Coinbase exécuté'); return true; }
          extra = g.proceeds; p.qty -= g.qty;
        }
      }
      const f = await this.broker.sell(p, this.prices[p.sym] ?? p.last, asset);
      this.recordSale(p, { proceeds: f.proceeds + extra, price: f.price }, reason);
      return true;
    } catch (e) {
      this.log('erreur', `Vente ${p.name} refusée : ${e.message}`);
      return false;
    }
  }

  // Pose (ou remonte) l'ordre de sécurité chez le courtier, qui vend même si le bot est arrêté.
  async guard(p, asset) {
    if (!p || !this.broker.canProtect?.(asset) || !this.canPlaceOrders()) return;
    const stop = p.peak * (1 - this.s.settings.trailing);
    if (p.guard && stop < p.guard.stop * 1.02) return; // on ne le bouge que s'il monte d'au moins 2 %
    try {
      if (p.guard) {
        const g = await this.broker.unprotect(p.guard, asset);
        p.guard = null;
        if (g?.qty) { this.recordSale(p, g, 'ordre de sécurité Coinbase exécuté'); return; }
      }
      p.guard = await this.broker.protect(p, asset, stop);
      this.log('securite', `Sécurité Coinbase sur ${p.name} : vente automatique si le prix passe sous ${usd(stop)} $, même si ton PC est éteint.`);
    } catch (e) {
      this.note('erreur', `Sécurité Coinbase impossible sur ${p.name} : ${e.message}`);
    }
  }

  // L'ordre de sécurité a-t-il vendu pendant que le bot ne regardait pas ?
  async checkGuard(p, asset) {
    if (!p.guard || !this.broker.guardFilled) return false;
    try {
      const g = await this.broker.guardFilled(p.guard, asset);
      if (g?.qty && (g.done || g.qty >= p.qty * 0.999)) { this.recordSale(p, g, 'ordre de sécurité Coinbase exécuté'); return true; }
      if (g?.qty) { p.cost *= 1 - g.qty / p.qty; p.qty -= g.qty; this.s.cash += g.proceeds; p.guard = null; } // vendu en partie
      else if (g?.gone) p.guard = null;
    } catch (e) { this.note('erreur', 'Vérification de la sécurité Coinbase : ' + e.message); }
    return false;
  }

  // ---------- Actus ----------
  async refreshNews() {
    const s = this.s;
    // Actus Yahoo : les actions détenues + les mieux notées (le flux accepte une liste limitée).
    const held = s.positions.filter((p) => p.kind === 'stock').map((p) => p.sym);
    const top = s.ranking.filter((r) => r.kind === 'stock').map((r) => r.sym);
    const stocks = [...new Set([...held, ...top, 'SPY', 'QQQ'])].slice(0, 40);
    const feeds = [...data.NEWS_FEEDS, data.STOCK_NEWS_FEED(stocks)];
    const results = await Promise.allSettled(feeds.map((f) => data.readFeed(f, 20)));
    const items = [];
    results.forEach((r, i) => {
      if (r.status === 'fulfilled') items.push(...r.value);
      else this.log('erreur', `Actus ${feeds[i].name} illisibles : ${r.reason.message}`);
    });
    const now = Date.now();
    for (const it of items) {
      it.coins = assetsIn(it.title);
      it.alert = has(it.title, BAD_WORDS);
      const key = 'n:' + it.title;
      if (s.seen[key]) continue;
      s.seen[key] = now;
      s.stats.newsRead++;
      if (now - it.date > 6 * H || !it.alert) continue;
      s.stats.alerts++;
      if (it.coins.length) {
        for (const c of it.coins) s.pauses.assets[c] = now + CONFIG.coinPauseHours * H;
        this.log('alerte', `Mauvaise nouvelle sur ${it.coins.join(', ')} → pas d’achat pendant ${CONFIG.coinPauseHours} h : « ${it.title} »`);
      } else if (has(it.title, MARKET_WORDS)) {
        s.pauses.all = now + CONFIG.marketPauseHours * H;
        s.pauses.allReason = it.title;
        this.log('alerte', `Mauvaise nouvelle pour tout le marché → aucun achat pendant ${CONFIG.marketPauseHours} h : « ${it.title} »`);
      }
    }
    s.news = items.sort((a, b) => b.date - a.date).slice(0, 80);

    try {
      const posts = await data.readFeed(data.TRUMP_FEED, 10);
      for (const p of posts) {
        p.alert = has(p.title, TRUMP_BAD);
        const key = 't:' + p.title;
        if (s.seen[key]) continue;
        s.seen[key] = now;
        s.stats.trumpRead++;
        if (p.alert && now - p.date < 6 * H) {
          s.stats.alerts++;
          s.pauses.all = now + CONFIG.marketPauseHours * H;
          s.pauses.allReason = 'Post de Trump : ' + p.title.slice(0, 120);
          this.log('alerte', `Post de Trump à risque → aucun achat pendant ${CONFIG.marketPauseHours} h`);
        }
      }
      s.trump = posts;
    } catch (e) {
      this.log('erreur', 'Posts de Trump illisibles : ' + e.message);
    }
    for (const [k, t] of Object.entries(s.seen)) if (now - t > 72 * H) delete s.seen[k];
  }

  // ---------- Prix ----------
  // Historique 1 h gardé en mémoire : complet au démarrage et toutes les 6 h, puis seulement les dernières bougies.
  async refreshPrices(deep) {
    const s = this.s, st = s.settings;
    this.hist ??= {};
    if (deep || !this.universeLoaded) {
      try {
        const u = await data.coinbaseUniverse(CONFIG.cryptoCount);
        const list = [...u.top];
        for (const p of s.positions) if (p.kind === 'crypto' && !list.some((c) => c.sym === p.sym)) list.push({ sym: p.sym, name: p.name });
        setCryptoUniverse(list);
        s.market.cryptoListed = u.listed;
        this.universeLoaded = true;
      } catch (e) { this.log('erreur', 'Liste des cryptos Coinbase : ' + e.message); }
    }
    let cbPrices = {};
    if (st.crypto) { try { cbPrices = await data.cryptoPrices(); } catch (e) { this.log('erreur', 'Prix Coinbase : ' + e.message); } }

    const merge = (old, add) => {
      if (!old) return add;
      const m = new Map();
      old.t.forEach((t, i) => m.set(t, i));
      const out = { t: [...old.t], o: [...old.o], h: [...old.h], l: [...old.l], c: [...old.c], v: [...old.v] };
      add.t.forEach((t, i) => {
        if (m.has(t)) { const j = m.get(t); for (const k of ['o', 'h', 'l', 'c', 'v']) out[k][j] = add[k][i]; }
        else for (const k of ['t', 'o', 'h', 'l', 'c', 'v']) out[k].push(add[k][i]);
      });
      const idx = out.t.map((_, i) => i).sort((x, y) => out.t[x] - out.t[y]).slice(-2200);
      return Object.fromEntries(['t', 'o', 'h', 'l', 'c', 'v'].map((k) => [k, idx.map((i) => out[k][i])]));
    };

    const list = ASSETS.filter((a) => (a.kind === 'crypto' ? st.crypto : st.stocks));
    let yahooOpen = false;
    const res = await data.pool(list, 6, async (a) => {
      const full = deep || !this.hist[a.sym];
      let h1, price;
      if (a.kind === 'crypto') {
        h1 = await data.candles1h(a.sym, full ? 6 : 1);
        price = cbPrices[a.sym] || h1.c.at(-1);
      } else {
        const y = await data.yahooChart(a.sym, full ? '6mo' : '5d');
        h1 = y.series; price = y.price; yahooOpen = yahooOpen || y.open;
      }
      h1 = full ? h1 : merge(this.hist[a.sym], h1);
      if (h1.c.length < 50) throw new Error('trop peu d’historique');
      this.hist[a.sym] = h1;
      this.prices[a.sym] = price;
      this.series[a.sym] = { 1: prep(h1), 2: prep(data.aggregate(h1, 2)), 4: prep(data.aggregate(h1, 4)) };
      const c = h1.c, back = a.kind === 'crypto' ? 24 : 7;
      s.market.assets[a.sym] = { price, ch24: c.length > back ? price / c[c.length - back] - 1 : 0 };
    });
    const bad = res.map((r, i) => (r.ok ? null : list[i].name)).filter(Boolean);
    s.market.loaded = res.length - bad.length;
    if (bad.length) this.note('erreur', `Prix illisibles pour ${bad.length} placement(s) sur ${res.length} : ${bad.slice(0, 8).join(', ')}${bad.length > 8 ? '…' : ''}`);
    try { s.market.stocksOpen = await this.broker.marketOpen(yahooOpen); } catch (e) { s.market.stocksOpen = yahooOpen; this.log('erreur', 'Horloge du courtier : ' + e.message); }
  }

  // ---------- Notes : chaque placement × stratégie × durée testé sur l'historique ----------
  rank() {
    const fee = (a) => FEES[a.kind];
    const rows = [];
    for (const a of ASSETS) {
      const ser = this.series[a.sym];
      if (!ser) continue;
      let best = null;
      for (const st of STRATEGIES) for (const tf of st.tfs) {
        const r = evaluate(st, ser[tf], fee(a), tf, this.s.settings.trailing, CONFIG.horizonHours);
        if (r.valid && (!best || r.mean - r.margin > best.mean - best.margin)) {
          best = { ...r, strategy: st.id, strategyName: st.name, tf };
        }
      }
      rows.push({ sym: a.sym, kind: a.kind, name: a.name, ...(best || { n: 0, mean: 0, margin: 0, winRate: 0, valid: false }) });
    }
    rows.sort((x, y) => (y.valid - x.valid) || (y.mean - y.margin) - (x.mean - x.margin));
    this.s.ranking = rows;
    this.s.lastBacktest = Date.now();
    const ok = rows.filter((r) => r.valid).length;
    this.log('analyse', `Notes recalculées sur l’historique : ${ok} placement(s) sur ${rows.length} ont une stratégie gagnante (règle : vente à −${Math.round(this.s.settings.trailing * 100)} % du plus haut).`);
  }

  tradable(asset) {
    if (asset.kind === 'stock' && !this.s.market.stocksOpen) return false;
    if (this.broker.canTradeAsset && !this.broker.canTradeAsset(asset)) return false;
    return true;
  }

  // ---------- Cycle principal ----------
  async cycle() {
    if (this.running) return;
    this.running = true;
    const s = this.s, st = s.settings;
    const now = Date.now();
    try {
      try { s.eurUsd = await data.eurToUsdc(); } catch (e) { this.log('erreur', 'Taux €→$ : ' + e.message); }
      try { s.broker = { ...(await this.broker.status()), label: this.broker.label, real: this.broker.real }; }
      catch (e) { s.broker = { ok: false, error: e.message, label: this.broker.label, real: this.broker.real }; this.log('erreur', 'Courtier : ' + e.message); }
      if (!s.startUsd && s.eurUsd) this.setBudget(s.budgetEur);

      try { s.market.fng = await data.fearGreed(); } catch (e) { this.log('erreur', 'Indice peur & avidité : ' + e.message); }
      await this.refreshNews();
      if (now - s.whalesAt > CONFIG.whalesEveryMinutes * 60000) {
        try { s.whales = await data.hyperliquidWhales(); } catch (e) { this.log('erreur', 'Baleines : ' + e.message); }
        s.whalesAt = now;
      }

      const deep = !this.universeLoaded || now - s.lastBacktest > CONFIG.backtestEveryHours * H || !s.ranking.length;
      await this.refreshPrices(deep);
      if (deep) this.rank();

      // 1) Ventes : chute de X % depuis le plus haut atteint depuis l'achat
      for (const p of [...s.positions]) {
        const asset = bySym[p.sym] || { sym: p.sym, kind: p.kind, name: p.name };
        if (await this.checkGuard(p, asset)) continue;
        const price = this.prices[p.sym];
        if (!price) continue;
        p.last = price;
        p.peak = Math.max(p.peak, price);
        const stop = p.peak * (1 - st.trailing);
        if (price > stop) { await this.guard(p, asset); continue; }
        {
          if (!this.tradable(asset)) {
            if (!s.pending[p.sym]) this.log('attente', `${p.name} est passé sous son seuil de vente, la bourse est fermée : vente dès l’ouverture.`);
            s.pending[p.sym] = true;
          } else if (this.canPlaceOrders()) {
            await this.sell(p, `chute de ${Math.round(st.trailing * 100)} % depuis son plus haut`);
          } else if (!s.pending[p.sym]) {
            s.pending[p.sym] = true;
            this.log('attente', `${p.name} devrait être vendu, mais l’argent réel n’est pas armé.`);
          }
        }
      }

      // 2) Arrêt total si tout le budget a trop baissé
      const eq = this.equity();
      s.peak = Math.max(s.peak, eq);
      if (!s.halted && s.peak > 0 && eq <= s.peak * (1 - st.kill)) {
        for (const p of [...s.positions]) {
          const asset = bySym[p.sym] || { sym: p.sym, kind: p.kind };
          if (this.tradable(asset) && this.canPlaceOrders()) await this.sell(p, 'arrêt total');
        }
        s.halted = true;
        s.haltReason = `Le budget a perdu ${Math.round(st.kill * 100)} % depuis son plus haut`;
        this.log('alerte', `ARRÊT TOTAL : ${s.haltReason}. Le bot ne rachète plus tant que tu ne le relances pas.`);
      }

      // Choix de Claude : vendre ce qui n'en fait pas partie (les achats suivent plus bas)
      const rotation = st.rotation && !this.broker.real;
      const choix = this.broker.real || rotation ? [] : s.choix;
      const mom = rotation ? this.momentum() : [];
      if (rotation) {
        // Remplace ce qui est sorti du haut du classement (marge ×2 pour éviter les allers-retours), après 5 jours minimum.
        const keep = new Set(mom.slice(0, st.maxPositions * 2).map((m) => m.sym));
        for (const p of [...s.positions]) {
          const asset = bySym[p.sym];
          if (!asset || !this.prices[p.sym] || keep.has(p.sym) || !this.tradable(asset)) continue;
          if (now - p.openedAt < CONFIG.rotationMinDays * 24 * H) continue;
          await this.sell(p, 'rotation : remplacé par un placement qui monte mieux');
        }
      }
      if (choix.length) for (const p of [...s.positions]) {
        const asset = bySym[p.sym];
        if (asset && this.prices[p.sym] && !choix.some((c) => c.sym === p.sym) && this.tradable(asset)) await this.sell(p, 'remplacé par un choix de Claude');
      }

      // 3) Achats / réinvestissement : le meilleur placement noté qui donne un signal maintenant
      const free = st.maxPositions - s.positions.length;
      if (free > 0 && s.cash >= CONFIG.minOrderUsd && s.autoBuy && !s.halted) {
        if (s.pauses.all > now) {
          this.note('attente', `Achats en pause jusqu’à ${new Date(s.pauses.all).toLocaleTimeString('fr-FR')} : ${s.pauses.allReason}`);
        } else {
          const cands = [];
          for (const c of choix) {
            const asset = bySym[c.sym];
            if (!asset || !this.prices[c.sym] || s.positions.some((p) => p.sym === c.sym)) continue;
            if ((s.pauses.assets[c.sym] || 0) > now || !this.tradable(asset)) continue;
            cands.push({ ...c, key: `choix:${c.sym}`, strategy: 'claude', strategyName: 'Choix de Claude' });
          }
          for (const m of mom) {
            const asset = bySym[m.sym];
            if (s.positions.some((p) => p.sym === m.sym) || (s.pauses.assets[m.sym] || 0) > now || (s.cooldown[m.sym] || 0) > now || !this.tradable(asset)) continue;
            cands.push({ sym: m.sym, key: `rot:${m.sym}:${now}`, strategy: 'rotation', strategyName: 'Rotation',
              why: `Rotation : ${pct(m.r60)} en 60 jours, ${pct(m.r30)} en 30 jours, régulier (classé ${mom.indexOf(m) + 1}ᵉ sur ${mom.length}).` });
          }
          if (!choix.length && !rotation) for (const r of s.ranking) {
            if (!r.valid) continue;
            const asset = bySym[r.sym];
            if (!asset) continue;
            if ((asset.kind === 'crypto' && !st.crypto) || (asset.kind === 'stock' && !st.stocks)) continue;
            if (s.positions.some((p) => p.sym === r.sym)) continue;
            if ((s.pauses.assets[r.sym] || 0) > now || (s.cooldown[r.sym] || 0) > now) continue;
            if (!this.tradable(asset)) continue;
            const strat = STRATEGIES.find((x) => x.id === r.strategy);
            const d = this.series[r.sym]?.[r.tf];
            if (!d || d.c.length < 2) continue;
            const i = d.c.length - 1;
            const key = `sig:${r.sym}|${r.strategy}|${r.tf}|${d.t[i]}`;
            if (s.seen[key] || !strat.entry(d, i)) continue;
            cands.push({ ...r, key });
          }
          let bought = 0;
          for (const c of cands) {
            if (bought >= free || s.cash < CONFIG.minOrderUsd) break;
            s.seen[c.key] = now;
            if (await this.buy(bySym[c.sym], c)) bought++;
          }
          if (!cands.length) this.note('attente', `Aucun signal d’achat pour l’instant : ${s.cash.toFixed(2)} $ attendent le prochain bon placement.`);
        }
      }

      s.equityHist.push({ t: now, v: this.equity() });
      if (s.equityHist.length > 3000) s.equityHist = s.equityHist.filter((_, i) => i % 2 === 0);
      s.lastCycle = now;
      s.lastError = null;
    } catch (e) {
      s.lastError = e.message;
      this.log('erreur', 'Cycle : ' + e.message);
    } finally {
      this.save();
      this.running = false;
    }
  }

  // Rotation : classe tous les placements par hausse régulière sur 60 jours (hausse ÷ agitation).
  // Ne garde que ceux qui montent sur 60 et 30 jours et restent à moins de 8 % de leur plus haut.
  momentum() {
    const D = 86400, st = this.s.settings, out = [];
    for (const a of ASSETS) {
      if ((a.kind === 'crypto' && !st.crypto) || (a.kind === 'stock' && !st.stocks)) continue;
      const d = this.series[a.sym]?.[1], price = this.prices[a.sym];
      if (!d || !price || d.t.length < 100) continue;
      const tEnd = d.t.at(-1), at = (days) => { const i = d.t.findIndex((t) => t >= tEnd - days * D); return i > 0 ? i : -1; };
      const i60 = at(60), i30 = at(30);
      if (i60 < 0 || i30 < 0) continue;
      const c = d.c.slice(i60), r60 = price / c[0] - 1, r30 = price / d.c[i30] - 1;
      const dd = price / Math.max(...c) - 1;
      let s2 = 0;
      for (let i = 1; i < c.length; i++) s2 += Math.log(c[i] / c[i - 1]) ** 2;
      const vol = Math.sqrt(s2) || 1; // agitation sur les 60 jours
      if (r60 > 0 && r30 > 0 && dd > -0.08) out.push({ sym: a.sym, score: r60 / vol, r60, r30 });
    }
    return out.sort((x, y) => y.score - x.score);
  }

  // Ajoute à chaque point la valeur qu'aurait le budget de départ placé dans le S&P 500.
  withSpy(points) {
    const s = this.s, spy0 = this.spyAt(s.equityHist[0]?.t ?? s.startedAt);
    if (!spy0) return points;
    return points.map((p) => { const v = this.spyAt(p.t); return v ? { ...p, spy: s.startUsd * v / spy0 } : p; });
  }

  // Une ligne d'attente n'est écrite qu'une fois par heure, pour ne pas noyer le journal.
  note(type, msg) {
    const last = this.s.log.find((l) => l.type === type);
    if (last && last.msg === msg && Date.now() - last.t < H) return;
    if (last && Date.now() - last.t < H && type === 'attente') return;
    this.log(type, msg);
  }

  // ---------- Ce que voit l'appli ----------
  view() {
    const s = this.s, now = Date.now(), st = s.settings;
    const eq = this.equity();
    return {
      mode: this.broker.id, modeLabel: this.broker.label, real: this.broker.real, liveArmed: s.liveArmed,
      canTrade: this.canPlaceOrders(), broker: s.broker,
      day: Math.floor((now - s.startedAt) / (24 * H)),
      budgetEur: s.budgetEur, eurUsd: s.eurUsd, startUsd: s.startUsd, cash: s.cash, equity: eq,
      profit: eq - s.startUsd, profitPct: s.startUsd ? eq / s.startUsd - 1 : 0,
      peak: s.peak, drawdown: s.peak ? 1 - eq / s.peak : 0, settings: st,
      autoBuy: s.autoBuy, halted: s.halted, haltReason: s.haltReason,
      choix: s.choix.filter((c) => !s.positions.some((p) => p.sym === c.sym)).map((c) => ({ ...c, name: bySym[c.sym]?.name ?? c.sym })),
      paused: s.pauses.all > now ? { until: s.pauses.all, reason: s.pauses.allReason } : null,
      assetPauses: Object.fromEntries(Object.entries(s.pauses.assets).filter(([, t]) => t > now)),
      positions: s.positions.map((p) => {
        const price = this.prices[p.sym] ?? p.last ?? p.entry;
        const value = p.qty * price;
        return { ...p, price, value, pnl: value * (1 - FEES[p.kind]) - p.cost, stop: p.peak * (1 - st.trailing), pending: !!s.pending[p.sym] };
      }),
      sales: s.sales.slice(0, 60), salesTotal: s.sales.reduce((a, x) => a + x.pnl, 0),
      followed: { crypto: ASSETS.filter((a) => a.kind === 'crypto').length, stock: ASSETS.filter((a) => a.kind === 'stock').length, loaded: s.market.loaded, cryptoListed: s.market.cryptoListed },
      ranking: s.ranking.map((r) => ({ ...r, price: s.market.assets[r.sym]?.price, ch24: s.market.assets[r.sym]?.ch24, held: s.positions.some((p) => p.sym === r.sym), paused: (s.pauses.assets[r.sym] || 0) > now, cooldown: (s.cooldown[r.sym] || 0) > now })),
      strategies: STRATEGIES.map((x) => ({ id: x.id, name: x.name, color: x.color, icon: x.icon, desc: x.desc })),
      equityHist: this.withSpy(s.equityHist.slice(-600)),
      carnet: s.carnet.map((p) => {
        const price = this.prices[p.sym], spy = this.prices.SPY;
        const ch = price ? price / p.p0 - 1 : null, spyCh = spy ? spy / p.spy0 - 1 : null;
        const done = now - p.t >= 7 * 24 * H && ch != null && spyCh != null;
        return { ...p, ch, spyCh, verdict: done ? (p.dir === 'up' ? ch > spyCh : ch < spyCh) : null };
      }), market: { fng: s.market.fng, stocksOpen: s.market.stocksOpen },
      news: s.news, trump: s.trump, whales: s.whales, stats: s.stats,
      lastCycle: s.lastCycle, lastBacktest: s.lastBacktest, lastError: s.lastError,
      cycleMinutes: CONFIG.cycleMinutes, log: s.log.slice(0, 150),
    };
  }
}
