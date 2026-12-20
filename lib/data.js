// Récupération des données publiques (aucune clé nécessaire).
const HEADERS = { 'User-Agent': 'claude-bot-simulation/1.0', Accept: '*/*' };
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Coinbase limite à ~10 requêtes/s par adresse : on espace les appels et on réessaie en cas de refus (429).
const GAP = { 'api.exchange.coinbase.com': 180 };
const nextSlot = {};
async function throttle(host) {
  const gap = GAP[host];
  if (!gap) return;
  const now = Date.now();
  const at = Math.max(now, nextSlot[host] || 0);
  nextSlot[host] = at + gap;
  if (at > now) await sleep(at - now);
}

export async function get(url, { json = true, timeout = 20000 } = {}) {
  const host = new URL(url).host;
  for (let attempt = 0; ; attempt++) {
    await throttle(host);
    const r = await fetch(url, { headers: HEADERS, signal: AbortSignal.timeout(timeout) });
    if (r.status === 429 && attempt < 4) { await sleep(1000 * (attempt + 1)); continue; }
    if (!r.ok) throw new Error(`HTTP ${r.status} sur ${host}`);
    return json ? r.json() : r.text();
  }
}

export async function post(url, body, { timeout = 20000 } = {}) {
  const r = await fetch(url, {
    method: 'POST',
    headers: { ...HEADERS, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeout),
  });
  if (!r.ok) throw new Error(`HTTP ${r.status} sur ${new URL(url).host}`);
  return r.json();
}

// ---------- Coinbase (prix) ----------
const CB = 'https://api.exchange.coinbase.com';

// Bougies 1 h terminées (la bougie en cours est exclue), de la plus ancienne à la plus récente.
export async function candles1h(coin, pages = 2) { // 300 bougies par page
  const g = 3600;
  const current = Math.floor(Date.now() / 1000 / g) * g;
  let end = current;
  const rows = new Map();
  for (let p = 0; p < pages; p++) {
    const start = end - 299 * g;
    const url = `${CB}/products/${coin}-USD/candles?granularity=${g}` +
      `&start=${new Date(start * 1000).toISOString()}&end=${new Date(end * 1000).toISOString()}`;
    const data = await get(url);
    for (const r of data) rows.set(r[0], r);
    end = start - g;
    if (data.length < 299) break; // plus d'historique avant
  }
  const sorted = [...rows.values()].filter((r) => r[0] < current).sort((a, b) => a[0] - b[0]);
  return {
    t: sorted.map((r) => r[0]), l: sorted.map((r) => r[1]), h: sorted.map((r) => r[2]),
    o: sorted.map((r) => r[3]), c: sorted.map((r) => r[4]), v: sorted.map((r) => r[5]),
  };
}

// Regroupe les bougies 1 h en bougies de k heures (seulement les groupes complets).
export function aggregate(s, k) {
  if (k === 1) return s;
  const g = k * 3600;
  const groups = new Map();
  for (let i = 0; i < s.t.length; i++) {
    const b = Math.floor(s.t[i] / g) * g;
    let x = groups.get(b);
    if (!x) { x = { t: b, o: s.o[i], h: s.h[i], l: s.l[i], c: s.c[i], v: 0, n: 0 }; groups.set(b, x); }
    x.h = Math.max(x.h, s.h[i]); x.l = Math.min(x.l, s.l[i]); x.c = s.c[i]; x.v += s.v[i]; x.n++;
  }
  const list = [...groups.values()].filter((x) => x.n === k).sort((a, b) => a.t - b.t);
  return {
    t: list.map((x) => x.t), o: list.map((x) => x.o), h: list.map((x) => x.h),
    l: list.map((x) => x.l), c: list.map((x) => x.c), v: list.map((x) => x.v),
  };
}

export async function ticker(coin) {
  const d = await get(`${CB}/products/${coin}-USD/ticker`);
  return Number(d.price);
}

// Nombre de cryptos cotées en USD et actives sur Coinbase.
export async function listedCount() {
  const products = await get(`${CB}/products`);
  return products.filter((p) => p.quote_currency === 'USD' && p.status === 'online' && !p.trading_disabled).length;
}

// Combien de USDC pour 1 €.
export async function eurToUsdc() {
  const d = await get('https://api.coinbase.com/v2/exchange-rates?currency=EUR');
  const r = Number(d?.data?.rates?.USDC);
  if (!r) throw new Error('taux EUR→USDC introuvable');
  return r;
}

// ---------- Indice peur & avidité ----------
export async function fearGreed() {
  const d = await get('https://api.alternative.me/fng/?limit=1');
  const x = d.data[0];
  return { value: Number(x.value), label: x.value_classification, ts: Number(x.timestamp) * 1000 };
}

// ---------- Actus (RSS) ----------
export const NEWS_FEEDS = [
  { name: 'Cryptoast', url: 'https://cryptoast.fr/feed/' },
  { name: 'Journal du Coin', url: 'https://journalducoin.com/feed/' },
  { name: 'Cointelegraph', url: 'https://cointelegraph.com/rss' },
  { name: 'CoinDesk', url: 'https://www.coindesk.com/arc/outboundfeeds/rss/' },
  { name: 'Decrypt', url: 'https://decrypt.co/feed' },
  { name: 'Bitcoin Magazine', url: 'https://bitcoinmagazine.com/feed' },
  { name: 'The Block', url: 'https://www.theblock.co/rss.xml' },
];
// Flux non officiel qui recopie les posts Truth Social de Donald Trump.
export const TRUMP_FEED = { name: 'Truth Social (Trump)', url: 'https://www.trumpstruth.org/feed' };

const decode = (s) => s
  .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
  .replace(/<[^>]+>/g, '')
  .replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#0?39;|&apos;|&#8217;/g, '’')
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ')
  .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
  .replace(/\s+/g, ' ').trim();

export async function readFeed(feed, max = 15) {
  const xml = await get(feed.url, { json: false });
  const items = [];
  for (const m of xml.matchAll(/<item[\s>][\s\S]*?<\/item>/g)) {
    const block = m[0];
    const pick = (tag) => { const r = block.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`)); return r ? decode(r[1]) : ''; };
    let title = pick('title');
    if (!title || /^\[No Title\]/i.test(title)) title = pick('description').slice(0, 220);
    const date = Date.parse(pick('pubDate')) || Date.now();
    if (title) items.push({ source: feed.name, title, link: pick('link'), date });
    if (items.length >= max) break;
  }
  return items;
}

// ---------- Baleines Hyperliquid ----------
export async function hyperliquidWhales(top = 30) {
  const lb = await get('https://stats-data.hyperliquid.xyz/Mainnet/leaderboard', { timeout: 60000 });
  const month = (row) => {
    const w = (row.windowPerformances || []).find((x) => x[0] === 'month');
    return w ? Number(w[1].pnl) : 0;
  };
  const best = lb.leaderboardRows
    .filter((r) => Number(r.accountValue) > 100000)
    .sort((a, b) => month(b) - month(a))
    .slice(0, top);
  const coins = {};
  for (const r of best) {
    try {
      const st = await post('https://api.hyperliquid.xyz/info', { type: 'clearinghouseState', user: r.ethAddress });
      for (const ap of st.assetPositions || []) {
        const p = ap.position;
        const size = Number(p.szi), val = Math.abs(Number(p.positionValue));
        if (!size || !val) continue;
        const c = (coins[p.coin] ||= { coin: p.coin, up: 0, down: 0, upVal: 0, totVal: 0 });
        if (size > 0) { c.up++; c.upVal += val; } else c.down++;
        c.totVal += val;
      }
    } catch { /* un compte illisible ne bloque pas les autres */ }
    await sleep(120);
  }
  return { traders: best.length, updatedAt: Date.now(), coins: Object.values(coins).sort((a, b) => b.totVal - a.totVal).slice(0, 8) };
}

// ---------- Actions (Yahoo Finance, gratuit, sans clé, non officiel) ----------
// Bougies 1 h terminées des 60 derniers jours, prix actuel et bourse ouverte ou non.
export async function yahooChart(sym, range = '60d') {
  const d = await get(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(sym)}?interval=60m&range=${range}&includePrePost=false`);
  const r = d?.chart?.result?.[0];
  if (!r) throw new Error('Yahoo : pas de données pour ' + sym);
  const q = r.indicators.quote[0];
  const ts = r.timestamp || [];
  const now = Date.now() / 1000;
  const out = { t: [], o: [], h: [], l: [], c: [], v: [] };
  for (let i = 0; i < ts.length; i++) {
    if (ts[i] % 3600 !== 1800) continue;            // les vraies bougies démarrent à h30 ; on écarte le point de clôture
    if (ts[i] + 3600 > now) continue;               // bougie pas encore terminée
    if ([q.open[i], q.high[i], q.low[i], q.close[i]].some((x) => x == null)) continue;
    out.t.push(ts[i]); out.o.push(q.open[i]); out.h.push(q.high[i]); out.l.push(q.low[i]); out.c.push(q.close[i]); out.v.push(q.volume[i] || 0);
  }
  const reg = r.meta.currentTradingPeriod?.regular;
  const open = !!reg && now >= reg.start && now < reg.end;
  return { series: out, price: Number(r.meta.regularMarketPrice), open };
}

export const STOCK_NEWS_FEED = (syms) => ({
  name: 'Yahoo Finance',
  url: `https://feeds.finance.yahoo.com/rss/2.0/headline?s=${syms.join(',')}&region=US&lang=en-US`,
});

// ---------- Grandes listes ----------
// Fait tourner fn sur chaque élément, `n` à la fois (plus rapide, sans surcharger les sites).
export async function pool(items, n, fn) {
  const out = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (next < items.length) {
      const i = next++;
      try { out[i] = { ok: true, value: await fn(items[i], i) }; } catch (e) { out[i] = { ok: false, error: e }; }
    }
  }));
  return out;
}

const STABLES = new Set(['USDT', 'USDC', 'DAI', 'PYUSD', 'EURC', 'GUSD', 'PAX', 'USDS', 'FDUSD', 'TUSD', 'RLUSD', 'USD1', 'GYEN', 'PAXG', 'XAUT', 'WBTC', 'CBBTC', 'CBETH', 'WETH', 'LSETH', 'MSOL', 'JITOSOL', 'STETH', 'WSTETH', 'RETH']);

// Les `n` cryptos les plus échangées en dollars sur Coinbase (hors stablecoins et jetons « emballés »).
export async function coinbaseUniverse(n = 60) {
  const [products, stats, currencies] = await Promise.all([get(`${CB}/products`), get(`${CB}/products/stats`), get(`${CB}/currencies`)]);
  const names = Object.fromEntries(currencies.map((c) => [c.id, c.name]));
  const rows = products
    .filter((p) => p.quote_currency === 'USD' && p.status === 'online' && !p.trading_disabled && !p.fx_stablecoin && !p.cancel_only && !STABLES.has(p.base_currency))
    .map((p) => {
      const s = stats[p.id] || {};
      const last = Number(s.stats_24hour?.last) || 0;
      return { sym: p.base_currency, name: names[p.base_currency] || p.base_currency, usdVol30: Number(s.stats_30day?.volume || 0) * last };
    })
    .filter((r) => r.usdVol30 > 0)
    .sort((a, b) => b.usdVol30 - a.usdVol30);
  return { listed: rows.length, top: rows.slice(0, n) };
}

// Prix de toutes les cryptos Coinbase en un seul appel.
export async function cryptoPrices() {
  const stats = await get(`${CB}/products/stats`);
  const out = {};
  for (const [id, s] of Object.entries(stats)) if (id.endsWith('-USD')) out[id.slice(0, -4)] = Number(s.stats_24hour?.last);
  return out;
}
