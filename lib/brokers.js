// Les « courtiers » : là où les ordres sont passés.
//  - SimBroker : argent fictif, tout se passe dans l'appli (par défaut).
//  - AlpacaBroker : vrai courtier (alpaca.markets). Compte « paper » = argent fictif chez Alpaca,
//    avec les vrais prix et les vrais ordres simulés ; compte « live » = argent réel.
// Les clés ne sont lues que dans le fichier .env, jamais écrites ailleurs ni envoyées à l'appli.
import crypto from 'node:crypto';
import { FEES } from './assets.js';
import { sleep } from './data.js';

export class SimBroker {
  constructor() {
    this.id = 'sim';
    this.label = 'Simulation (argent fictif)';
    this.real = false;
  }
  async status() { return { ok: true }; }
  async marketOpen(yahooOpen) { return yahooOpen; }
  async buy(asset, usd, price) {
    return { qty: (usd * (1 - FEES[asset.kind])) / price, price, cost: usd };
  }
  async sell(pos, price) {
    return { proceeds: pos.qty * price * (1 - FEES[pos.kind]), price };
  }
}

export class AlpacaBroker {
  constructor({ key, secret, live }) {
    this.key = key;
    this.secret = secret;
    this.live = live;
    this.real = live;
    this.id = live ? 'alpaca-live' : 'alpaca-paper';
    this.label = live ? 'Alpaca · ARGENT RÉEL' : 'Alpaca · compte d’essai (argent fictif)';
    this.base = live ? 'https://api.alpaca.markets' : 'https://paper-api.alpaca.markets';
    this.cryptoOk = null;
  }

  async req(method, path, body) {
    const r = await fetch(this.base + path, {
      method,
      headers: { 'APCA-API-KEY-ID': this.key, 'APCA-API-SECRET-KEY': this.secret, 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(20000),
    });
    const text = await r.text();
    if (!r.ok) throw new Error(`Alpaca ${r.status} : ${text.slice(0, 200)}`);
    return text ? JSON.parse(text) : null;
  }

  sym(asset) { return asset.kind === 'crypto' ? `${asset.sym}/USD` : asset.sym; }
  posSym(asset) { return asset.kind === 'crypto' ? `${asset.sym}USD` : asset.sym; }
  tif(asset) { return asset.kind === 'crypto' ? 'gtc' : 'day'; }

  async status() {
    const a = await this.req('GET', '/v2/account');
    if (!this.cryptoOk) {
      const list = await this.req('GET', '/v2/assets?status=active&asset_class=crypto');
      this.cryptoOk = new Set(list.filter((x) => x.tradable && x.symbol.endsWith('/USD')).map((x) => x.symbol.replace('/USD', '')));
    }
    return {
      ok: a.status === 'ACTIVE' && !a.trading_blocked,
      accountStatus: a.status, cash: Number(a.cash), equity: Number(a.equity),
      buyingPower: Number(a.buying_power), currency: a.currency, cryptoOk: [...this.cryptoOk],
    };
  }

  async marketOpen() {
    const c = await this.req('GET', '/v2/clock');
    return !!c.is_open;
  }

  canTradeAsset(asset) {
    return asset.kind === 'stock' || !this.cryptoOk || this.cryptoOk.has(asset.sym);
  }

  async waitFill(id) {
    for (let i = 0; i < 30; i++) {
      const o = await this.req('GET', `/v2/orders/${id}`);
      if (o.status === 'filled') return o;
      if (['canceled', 'expired', 'rejected', 'suspended'].includes(o.status)) throw new Error(`Ordre ${o.status} par Alpaca`);
      await sleep(1000);
    }
    throw new Error('Ordre toujours en attente chez Alpaca après 30 s');
  }

  async buy(asset, usd) {
    const o = await this.req('POST', '/v2/orders', {
      symbol: this.sym(asset), notional: usd.toFixed(2), side: 'buy', type: 'market', time_in_force: this.tif(asset),
    });
    const f = await this.waitFill(o.id);
    return { qty: Number(f.filled_qty), price: Number(f.filled_avg_price), cost: usd, orderId: o.id };
  }

  async sell(pos, _price, asset) {
    // On ne vend jamais plus que ce qu'Alpaca indique comme disponible (les frais crypto sont pris sur la quantité).
    let qty = pos.qty;
    try {
      const p = await this.req('GET', `/v2/positions/${encodeURIComponent(this.posSym(asset))}`);
      qty = Math.min(qty, Number(p.qty_available ?? p.qty));
    } catch { /* position introuvable : on tente avec notre quantité */ }
    const o = await this.req('POST', '/v2/orders', {
      symbol: this.sym(asset), qty: String(qty), side: 'sell', type: 'market', time_in_force: this.tif(asset),
    });
    const f = await this.waitFill(o.id);
    return { proceeds: Number(f.filled_qty) * Number(f.filled_avg_price), price: Number(f.filled_avg_price), orderId: o.id };
  }
}

// ---------- Coinbase (cryptos, ARGENT RÉEL) ----------
// Clé « CDP » de type ECDSA créée par toi sur Coinbase. Les ordres sont en USDC (paires XXX-USDC).
export class CoinbaseBroker {
  constructor({ keyName, privateKey }) {
    this.keyName = keyName;
    this.key = crypto.createPrivateKey(privateKey.replace(/\\n/g, '\n'));
    this.id = 'coinbase';
    this.label = 'Coinbase · ARGENT RÉEL (cryptos)';
    this.real = true;
    this.host = 'api.coinbase.com';
    this.prefix = '/api/v3/brokerage';
    this.products = null;
  }

  jwt(method, path) {
    const b64 = (o) => Buffer.from(typeof o === 'string' ? o : JSON.stringify(o)).toString('base64url');
    const now = Math.floor(Date.now() / 1000);
    const head = b64({ alg: 'ES256', typ: 'JWT', kid: this.keyName, nonce: crypto.randomBytes(16).toString('hex') });
    const body = b64({ iss: 'cdp', sub: this.keyName, nbf: now, exp: now + 120, uri: `${method} ${this.host}${path}` });
    const sig = crypto.sign('sha256', Buffer.from(`${head}.${body}`), { key: this.key, dsaEncoding: 'ieee-p1363' }).toString('base64url');
    return `${head}.${body}.${sig}`;
  }

  async req(method, path, body, query = '') {
    const full = this.prefix + path;
    const r = await fetch(`https://${this.host}${full}${query}`, {
      method,
      headers: { Authorization: 'Bearer ' + this.jwt(method, full), 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(20000),
    });
    const text = await r.text();
    if (!r.ok) throw new Error(`Coinbase ${r.status} : ${text.slice(0, 200)}`);
    return text ? JSON.parse(text) : null;
  }

  async balances() {
    const out = {};
    let cursor = '';
    for (let i = 0; i < 10; i++) {
      const d = await this.req('GET', '/accounts', null, `?limit=250${cursor ? '&cursor=' + cursor : ''}`);
      for (const a of d.accounts) out[a.currency] = (out[a.currency] || 0) + Number(a.available_balance?.value || 0);
      if (!d.has_next) break;
      cursor = d.cursor;
    }
    return out;
  }

  async status() {
    const b = await this.balances();
    if (!this.products) {
      const d = await this.req('GET', '/products', null, '?product_type=SPOT&limit=1000');
      this.products = new Map(d.products.filter((x) => x.quote_currency_id === 'USDC' && !x.trading_disabled && !x.is_disabled && !x.cancel_only)
        .map((x) => [x.base_currency_id, x]));
    }
    return { ok: true, cash: b.USDC || 0, currency: 'USDC', eur: b.EUR || 0, cryptoOk: [...this.products.keys()] };
  }

  async marketOpen(yahooOpen) { return yahooOpen; }
  canTradeAsset(asset) { return asset.kind === 'crypto' && (!this.products || this.products.has(asset.sym)); }

  async waitFill(id) {
    for (let i = 0; i < 30; i++) {
      const { order: o } = await this.req('GET', `/orders/historical/${id}`);
      if (o.status === 'FILLED') return o;
      if (['CANCELLED', 'EXPIRED', 'FAILED'].includes(o.status)) {
        if (Number(o.filled_size) > 0) return o; // rempli en partie : on garde ce qui a été rempli
        throw new Error(`Ordre ${o.status} par Coinbase`);
      }
      await sleep(1000);
    }
    throw new Error('Ordre toujours en attente chez Coinbase après 30 s');
  }

  async order(productId, side, conf) {
    const d = await this.req('POST', '/orders', { client_order_id: crypto.randomUUID(), product_id: productId, side, order_configuration: { market_market_ioc: conf } });
    if (!d.success) throw new Error('Refusé par Coinbase : ' + (d.error_response?.message || d.error_response?.error || JSON.stringify(d).slice(0, 160)));
    return this.waitFill(d.success_response.order_id);
  }

  async buy(asset, usd) {
    const b = await this.balances();
    if ((b.USDC || 0) < usd) throw new Error(`Pas assez d’USDC sur Coinbase (${(b.USDC || 0).toFixed(2)} disponibles, ${usd.toFixed(2)} nécessaires)`);
    const o = await this.order(`${asset.sym}-USDC`, 'BUY', { quote_size: usd.toFixed(2) });
    return { qty: Number(o.filled_size), price: Number(o.average_filled_price), cost: usd, orderId: o.order_id };
  }

  async sell(pos, _price, asset) {
    const b = await this.balances();
    const p = this.products?.get(asset.sym);
    const inc = p ? Number(p.base_increment) : 1e-8;
    const dec = Math.max(0, Math.round(-Math.log10(inc)));
    const qty = Math.floor(Math.min(pos.qty, b[asset.sym] ?? pos.qty) / inc) * inc;
    if (!(qty > 0)) throw new Error(`Plus de ${asset.sym} disponible sur Coinbase`);
    const o = await this.order(`${asset.sym}-USDC`, 'SELL', { base_size: qty.toFixed(dec) });
    return { proceeds: Number(o.filled_value) - Number(o.total_fees || 0), price: Number(o.average_filled_price), orderId: o.order_id };
  }

  // ---- Sécurité côté Coinbase : un ordre « stop » qui vend même si le PC est éteint ----
  round(x, inc) {
    const dec = Math.max(0, Math.round(-Math.log10(inc)));
    return (Math.floor(x / inc + 1e-9) * inc).toFixed(dec);
  }

  async protect(pos, asset, stopPrice) {
    const p = this.products?.get(asset.sym);
    const qInc = p ? Number(p.quote_increment) : 1e-8;
    const bInc = p ? Number(p.base_increment) : 1e-8;
    const b = await this.balances();
    const size = this.round(Math.min(pos.qty, b[asset.sym] ?? pos.qty), bInc);
    if (!(Number(size) > 0)) throw new Error('quantité nulle');
    const d = await this.req('POST', '/orders', {
      client_order_id: crypto.randomUUID(), product_id: `${asset.sym}-USDC`, side: 'SELL',
      order_configuration: { stop_limit_stop_limit_gtc: {
        base_size: size,
        stop_price: this.round(stopPrice, qInc),
        limit_price: this.round(stopPrice * 0.95, qInc), // 5 % de marge pour être sûr d'être vendu en cas de chute rapide
        stop_direction: 'STOP_DIRECTION_STOP_DOWN',
      } },
    });
    if (!d.success) throw new Error(d.error_response?.message || d.error_response?.error || 'refusé');
    return { id: d.success_response.order_id, stop: stopPrice };
  }

  async unprotect(guard) {
    const d = await this.req('POST', '/orders/batch_cancel', { order_ids: [guard.id] });
    const r = d.results?.[0];
    if (r && !r.success && r.failure_reason !== 'UNKNOWN_CANCEL_ORDER') {
      // L'ordre a peut-être déjà été exécuté : on le dit à l'appelant
      const f = await this.guardFilled(guard);
      if (f) return f;
      throw new Error('Annulation du stop refusée : ' + r.failure_reason);
    }
    return null;
  }

  // Si le stop a été exécuté (en tout ou partie), renvoie la vente.
  async guardFilled(guard) {
    const { order: o } = await this.req('GET', `/orders/historical/${guard.id}`);
    if (Number(o.filled_size) > 0 && ['FILLED', 'CANCELLED', 'EXPIRED'].includes(o.status)) {
      return { proceeds: Number(o.filled_value) - Number(o.total_fees || 0), price: Number(o.average_filled_price), qty: Number(o.filled_size), done: o.status === 'FILLED' };
    }
    if (['CANCELLED', 'EXPIRED', 'FAILED'].includes(o.status)) return { gone: true };
    return null;
  }
}

// ---------- Plusieurs comptes : cryptos → Coinbase, bourse → Alpaca ----------
export class MultiBroker {
  constructor({ crypto, stock }) {
    this.parts = { crypto, stock };
    this.real = !!(crypto?.real || stock?.real);
    this.id = ['multi', crypto?.id, stock?.id].filter(Boolean).join(':');
    this.label = [crypto && `Cryptos : ${crypto.label}`, stock && `Bourse : ${stock.label}`].filter(Boolean).join(' · ');
  }
  of(kind) { const b = this.parts[kind]; if (!b) throw new Error(`Aucun compte branché pour ${kind === 'crypto' ? 'les cryptos' : 'la bourse'}`); return b; }
  async status() {
    const out = { ok: true, parts: [] };
    for (const [kind, b] of Object.entries(this.parts)) {
      if (!b) { out.parts.push({ kind, label: 'aucun compte branché', ok: false, missing: true }); continue; }
      try { out.parts.push({ kind, label: b.label, ...(await b.status()) }); }
      catch (e) { out.ok = false; out.parts.push({ kind, label: b.label, ok: false, error: e.message }); }
    }
    return out;
  }
  async marketOpen(yahooOpen) { return this.parts.stock ? this.parts.stock.marketOpen(yahooOpen) : yahooOpen; }
  canTradeAsset(asset) { const b = this.parts[asset.kind]; return !!b && (!b.canTradeAsset || b.canTradeAsset(asset)); }
  buy(asset, usd, price) { return this.of(asset.kind).buy(asset, usd, price); }
  sell(pos, price, asset) { return this.of(asset.kind).sell(pos, price, asset); }
  canProtect(asset) { return !!this.parts[asset.kind]?.protect; }
  protect(pos, asset, stop) { return this.of(asset.kind).protect(pos, asset, stop); }
  unprotect(guard, asset) { return this.of(asset.kind).unprotect(guard); }
  guardFilled(guard, asset) { return this.of(asset.kind).guardFilled(guard); }
}

export function makeBroker(env) {
  const key = env.ALPACA_KEY_ID?.trim();
  const secret = env.ALPACA_SECRET_KEY?.trim();
  const alpaca = key && secret ? new AlpacaBroker({ key, secret, live: env.ALPACA_LIVE === 'true' }) : null;
  const cbName = env.COINBASE_API_KEY_NAME?.trim();
  const cbKey = env.COINBASE_API_PRIVATE_KEY?.trim();
  const coinbase = cbName && cbKey ? new CoinbaseBroker({ keyName: cbName, privateKey: cbKey }) : null;
  if (coinbase) return new MultiBroker({ crypto: coinbase, stock: alpaca });
  if (alpaca) return alpaca;
  return new SimBroker();
}
