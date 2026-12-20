let S = null;
let tab = 'home';
let newsFilter = 'all';
let budgetDraft = null;
let kindFilter = 'all';
let search = '';
let showAll = false;

const $ = (sel) => document.querySelector(sel);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const nf = (n, d = 2) => Number(n || 0).toLocaleString('fr-FR', { minimumFractionDigits: d, maximumFractionDigits: d });
const px = (n) => (n == null ? '…' : n >= 100 ? nf(n, 2) : n >= 1 ? nf(n, 3) : Number(n).toPrecision(4));
const sign = (n) => (n >= 0 ? '+' : '');
const pc = (x, d = 1) => `${sign(x)}${nf(x * 100, d)} %`;
const eur = (usd) => (S.eurUsd ? usd / S.eurUsd : usd);
const money = (usd, d = 2) => `${nf(eur(usd), d)} €`;
const smoney = (usd) => `${sign(usd)}${money(usd)}`;
const time = (t) => new Date(t).toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
const ago = (t) => { const m = Math.round((Date.now() - t) / 60000); return m < 1 ? 'à l’instant' : m < 60 ? `il y a ${m} min` : m < 2880 ? `il y a ${Math.round(m / 60)} h` : `il y a ${Math.round(m / 1440)} j`; };
const kind = (k) => `<span class="kind ${k}">${k === 'crypto' ? 'CRYPTO' : 'BOURSE'}</span>`;

function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('show'); setTimeout(() => t.classList.remove('show'), 2800); }

// Sur GitHub Pages, le site lit l'état écrit par le bot toutes les 15 min et ne peut rien changer.
const GITHUB = location.hostname.endsWith('github.io');
async function api(path, body) {
  if (GITHUB && body !== undefined) throw new Error('Site en lecture seule : le bot tourne sur GitHub, demande à Claude pour changer un réglage');
  if (GITHUB) path = 'state.json?' + Date.now();
  const r = await fetch(path, body === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const j = await r.json();
  if (!r.ok) throw new Error(j.error || 'Erreur');
  return j;
}
async function load() {
  try { S = await api('/api/state'); render(); } catch (e) { $('#view').innerHTML = `<div class="card">Serveur injoignable : ${esc(e.message)}</div>`; }
}
async function act(path, body, ok) {
  try { S = await api(path, body); if (ok) toast(ok); render(); } catch (e) { toast(e.message); }
}

function banner() {
  const b = $('#banner');
  if (S.real && S.liveArmed) { b.className = 'sim-banner armed'; b.textContent = 'ARGENT RÉEL · le bot passe de vrais ordres'; }
  else if (S.real) { b.className = 'sim-banner real'; b.textContent = 'ARGENT RÉEL connecté · désarmé, aucun ordre passé'; }
  else if (S.mode === 'alpaca-paper') { b.className = 'sim-banner paper'; b.textContent = 'Compte d’essai Alpaca · vrais prix, argent fictif'; }
  else { b.className = 'sim-banner'; b.textContent = 'SIMULATION · argent fictif, aucun ordre réel'; }
}

function statusPill() {
  if (S.halted) return '<span class="pill bad">● Arrêt total</span>';
  if (!S.canTrade) return '<span class="pill bad">● Désarmé</span>';
  if (S.paused) return '<span class="pill warn">● Achats en pause</span>';
  if (!S.autoBuy) return '<span class="pill warn">● Achats auto coupés</span>';
  return '<span class="pill ok">● En marche</span>';
}

function sparkline(points, w = 380, h = 90) {
  if (!points || points.length < 2) return '<p class="mut small">Pas encore assez de points (un toutes les 5 min).</p>';
  const vs = points.map((p) => p.v ?? p);
  const ss = points.map((p) => p.spy); // valeur du même budget placé dans le S&P 500 (absente sur les vieux points)
  const all = [...vs, ...ss.filter((x) => x != null)];
  const min = Math.min(...all), max = Math.max(...all), span = max - min || 1;
  const line = (arr) => arr.map((v, i) => (v == null ? null : `${(i / (arr.length - 1)) * w},${h - 4 - ((v - min) / span) * (h - 8)}`)).filter(Boolean).join(' ');
  const col = vs[vs.length - 1] >= vs[0] ? 'var(--green)' : 'var(--red)';
  const spyLine = ss.some((x) => x != null) ? `<polyline points="${line(ss)}" fill="none" stroke="#94a3b8" stroke-width="1.6" stroke-dasharray="5 4" vector-effect="non-scaling-stroke"/>` : '';
  return `<svg viewBox="0 0 ${w} ${h}" width="100%" height="${h}" preserveAspectRatio="none" role="img" aria-label="Budget du bot comparé au S&P 500">${spyLine}<polyline points="${line(vs)}" fill="none" stroke="${col}" stroke-width="2.2" vector-effect="non-scaling-stroke"/></svg>`;
}

// ---------- Accueil ----------
function position(x) {
  const span = x.peak - x.stop || 1;
  const at = Math.max(0, Math.min(100, ((x.price - x.stop) / span) * 100));
  const fromPeak = x.price / x.peak - 1;
  return `<div class="pos">
    <div class="row between"><div><b>${esc(x.name)}</b>${kind(x.kind)}<div class="mut small">acheté ${ago(x.openedAt)} · ${money(x.cost)} misés</div></div>
      <div style="text-align:right"><b class="${x.pnl >= 0 ? 'up' : 'down'}">${smoney(x.pnl)}</b><div class="small ${x.pnl >= 0 ? 'up' : 'down'}">${pc(x.pnl / x.cost)}</div></div></div>
    <div class="stopbar"><i style="left:${at}%"></i></div>
    <div class="row between mut small"><span>vente auto à ${px(x.stop)} $</span><span>maintenant ${px(x.price)} $</span><span>plus haut ${px(x.peak)} $</span></div>
    <div class="why">${x.pending ? '<b style="color:var(--yellow)">Sous le seuil : vente dès que possible.</b> ' : ''}Il laisse monter tant que ça ne retombe pas de ${Math.round(S.settings.trailing * 100)} % depuis le plus haut (actuellement ${pc(fromPeak)}).${x.guard ? ` <b style="color:#34d399">Sécurité Coinbase posée à ${px(x.guard.stop)} $</b> : vend même si le PC est éteint.` : ''}<br>Pourquoi il a acheté : ${esc(x.why)}</div>
    <div style="text-align:right;margin-top:8px"><button class="pill or" onclick="if(confirm('Vendre ${esc(x.name)} maintenant ?'))act('/api/sell',{sym:'${x.sym}'},'Ordre de vente envoyé')">Vendre maintenant</button></div>
  </div>`;
}

function home() {
  const p = S.profit, budget = budgetDraft ?? S.budgetEur;
  const invested = S.positions.reduce((a, x) => a + x.value, 0);
  return `
  <h1>Accueil <span class="mut small" style="font-weight:400">· jour ${S.day + 1}</span></h1>
  ${S.halted ? `<div class="card halt"><h2>ARRÊT TOTAL</h2><p class="small">${esc(S.haltReason)}. Le bot a tout vendu et ne rachète plus.</p><button class="btn ghost" onclick="act('/api/resume',{}, 'Bot relancé')">Relancer le bot</button></div>` : ''}
  ${S.real && !S.liveArmed ? `<div class="card warnbox">Compte en argent réel branché, mais <b>désarmé</b> : le bot analyse et te dit ce qu’il ferait, sans passer d’ordre. Pour l’armer : onglet Réglages.</div>` : ''}
  ${S.paused ? `<div class="card"><b style="color:var(--yellow)">Achats en pause</b> jusqu’à ${time(S.paused.until)}<p class="mut small">${esc(S.paused.reason)}</p></div>` : ''}
  <div class="card">
    <div class="row between"><h2>Ton argent</h2>${statusPill()}</div>
    <div class="wallet">
      <div class="row between"><b>🤖 Claude Bot</b><span class="tag">${S.real ? 'RÉEL' : 'FICTIF'}</span></div>
      <div class="small" style="margin-top:10px;opacity:.9">Gagné / perdu depuis le départ</div>
      <div class="big">${smoney(p)}</div>
      <span class="gain ${p >= 0 ? 'up' : 'down'}">${pc(S.profitPct, 2)}</span>
      <div class="small" style="margin-top:10px;opacity:.95">Total ${money(S.equity)} · placé ${money(invested)} · libre ${money(S.cash)}</div>
    </div>
    <h3>Budget confié au bot</h3>
    <div class="budget"><input id="budget" type="number" min="10" step="1" value="${budget}" oninput="budgetDraft=Number(this.value)||null"> €</div>
    <div class="chips">${[50, 100, 250, 500].map((v) => `<button class="chip ${budget === v ? 'on' : ''}" onclick="budgetDraft=${v};render()">${v} €</button>`).join('')}</div>
    <button class="btn" onclick="setBudget()">${budgetDraft && budgetDraft !== S.budgetEur ? 'Confier ce budget au bot' : 'Budget en place ✓'}</button>
    <p class="mut small">Le bot ne dépense jamais plus que ce budget, même si ton compte contient plus.</p>
  </div>

  <div class="card">
    <div class="row between"><h2>Ce que le bot a acheté</h2><span class="mut small">${S.positions.length} / ${S.settings.maxPositions}</span></div>
    ${S.positions.length ? S.positions.map(position).join('') : `<p class="mut small">Rien pour l’instant : ${money(S.cash)} attendent un signal. Le bot n’achète que ce qui a gagné sur l’historique avec sa règle de vente, et seulement au moment où sa stratégie donne un signal.</p>`}
    ${S.choix.length ? `<div class="why"><b>Choisis par Claude, achat dès que possible (bourse ouverte, pas de pause actu) :</b><br>${S.choix.map((c) => `<b>${esc(c.name)}</b> : ${esc(c.why)}`).join('<br>')}</div>` : ''}
  </div>

  <div class="card">
    <div class="row between"><h2>Ventes</h2><span class="${S.salesTotal >= 0 ? 'up' : 'down'}">${smoney(S.salesTotal)}</span></div>
    ${S.sales.length ? `<div class="list">${S.sales.slice(0, 8).map((x) => `<div class="row between"><div><b>${esc(x.name)}</b>${kind(x.kind)}<div class="mut small">${esc(x.reason)} · ${time(x.t)}</div></div><div style="text-align:right"><b class="${x.pnl >= 0 ? 'up' : 'down'}">${smoney(x.pnl)}</b><div class="mut small">${pc(x.pnl / x.cost)}</div></div></div>`).join('')}</div>` : '<p class="mut small">Pas encore de vente. Après chaque vente, l’argent revient dans le budget et le bot le replace sur le prochain meilleur placement.</p>'}
    <div class="row" style="margin-top:12px"><span class="mut small">Sécurité</span>
      <div class="bar"><i style="width:${Math.min(100, (S.drawdown / S.settings.kill) * 100)}%;background:var(--red)"></i></div>
      <span class="small">${nf(S.drawdown * 100, 1)} % / arrêt total à ${Math.round(S.settings.kill * 100)} %</span></div>
  </div>
  <div class="card"><h2>Évolution du budget</h2>${vsSpy()}${sparkline(S.equityHist)}</div>`;
}

// Le bot fait-il mieux que d'acheter le S&P 500 et de ne plus y toucher ?
function vsSpy() {
  const last = S.equityHist.at(-1);
  if (!last?.spy || !S.startUsd) return '<p class="mut small">Comparaison au S&P 500 : en attente des prix.</p>';
  const bot = last.v / S.startUsd - 1, spy = last.spy / S.startUsd - 1, ahead = bot >= spy;
  return `<p class="small">Bot <b class="${bot >= 0 ? 'up' : 'down'}">${pc(bot)}</b> · S&P 500 <b class="${spy >= 0 ? 'up' : 'down'}">${pc(spy)}</b> (pointillés) depuis le départ.
    <b class="${ahead ? 'up' : 'down'}">${ahead ? 'Le bot fait mieux' : 'Le S&P 500 fait mieux'}</b> de ${nf(Math.abs(bot - spy) * 100, 1)} points.</p>`;
}

function setBudget() {
  const v = Number($('#budget').value);
  if (!budgetDraft || v === S.budgetEur) return;
  act('/api/budget', { eur: v }, `Budget fixé à ${v} €`).then(() => { budgetDraft = null; });
}

// ---------- Marchés : la note de chaque placement ± marge d'erreur ----------
function rankRows() {
  const q = search.trim().toLowerCase();
  const rows = S.ranking
    .map((r, i) => ({ ...r, pos: i + 1 }))
    .filter((r) => (kindFilter === 'all' || r.kind === kindFilter) && (!q || r.name.toLowerCase().includes(q) || r.sym.toLowerCase().includes(q)));
  const shown = showAll || q ? rows : rows.slice(0, 40);
  const scale = Math.min(0.4, Math.max(0.05, ...S.ranking.filter((r) => r.valid).map((r) => Math.abs(r.mean) + r.margin)));
  const posOf = (x) => 50 + (Math.max(-scale, Math.min(scale, x)) / scale) * 50;
  return shown.map((r) => `
      <div class="rank"><span class="n">${r.pos}</span>
        <div class="grow"><b>${esc(r.name)}</b> <span class="mut small">${esc(r.sym)}</span>${kind(r.kind)}
          ${r.held ? '<span class="pill ok" style="padding:1px 7px;margin-left:4px">acheté</span>' : ''}${r.paused ? '<span class="pill warn" style="padding:1px 7px;margin-left:4px">pause actu</span>' : ''}${r.cooldown ? '<span class="pill warn" style="padding:1px 7px;margin-left:4px">vendu il y a peu</span>' : ''}
          <div class="mut small">${r.valid ? `${esc(r.strategyName)} · ${r.tf}H · ${r.n} achats testés, ${Math.round(r.winRate * 100)} % gagnants` : 'aucune stratégie gagnante : le bot n’y touche pas'}</div>
          ${r.valid ? `<div class="ci"><span class="zero" style="left:50%"></span><i style="left:${posOf(r.mean - r.margin)}%;width:${posOf(r.mean + r.margin) - posOf(r.mean - r.margin)}%"></i><b style="left:${posOf(r.mean)}%"></b></div>` : ''}
        </div>
        <div style="text-align:right">${r.valid ? `<b class="up">${pc(r.mean)}</b><div class="mut small">± ${nf(r.margin * 100, 1)} %</div>` : '<span class="mut small">—</span>'}
          <div class="small">${px(r.price)} $ <span class="${(r.ch24 || 0) >= 0 ? 'up' : 'down'}">${pc(r.ch24 || 0)}</span></div></div>
      </div>`).join('') + (!showAll && !q && rows.length > 40 ? `<div style="text-align:center"><button class="pill or" onclick="showAll=true;render()">Voir les ${rows.length - 40} autres</button></div>` : '')
    || '<p class="mut small">Rien ne correspond (ou calcul en cours, environ 2 min au premier lancement)…</p>';
}
function onSearch(v) { search = v; $('#rank-list').innerHTML = rankRows(); }

function market() {
  const f = S.market.fng, fo = S.followed || {};
  const valid = S.ranking.filter((r) => r.valid);
  return `
  <h1>Marchés</h1>
  <div class="card">
    <div class="row between"><span>Le bot suit</span><b>${fo.crypto ?? '…'} cryptos · ${fo.stock ?? '…'} actions et fonds</b></div>
    <p class="mut small">Cryptos : les ${fo.crypto} plus échangées sur Coinbase (sur ${fo.cryptoListed ?? '…'} cotées), liste mise à jour toutes les 6 h. Bourse : grandes actions américaines, tech, crypto, santé, énergie, Chine, et fonds (S&amp;P 500, Nasdaq, or, pétrole, pays…).</p>
    <div class="row between"><span>Bourse US</span>${S.market.stocksOpen ? '<span class="pill ok">ouverte</span>' : '<span class="pill warn">fermée</span>'}</div>
    <p class="mut small">Ouverte de 15 h 30 à 22 h (heure de Paris), du lundi au vendredi. Les cryptos s’échangent tout le temps.${f ? ` Humeur du marché crypto : ${f.value}/100.` : ''}</p>
  </div>
  <div class="card">
    <h2>Classement du bot</h2>
    <p class="mut small">${valid.length} placement(s) sur ${S.ranking.length} ont une stratégie gagnante. Pour chacun, le bot rejoue ses 7 stratégies sur l’historique (${S.lastBacktest ? ago(S.lastBacktest) : 'en cours'}) avec ta règle : il garde tant que ça monte, il vend si ça retombe de ${Math.round(S.settings.trailing * 100)} % depuis le plus haut. Le chiffre = gain moyen par achat, frais compris, <b>± marge d’erreur</b> (95 %). Peu d’achats testés = grosse marge = note peu fiable. Le classement se fait sur le cas prudent (gain moins marge) : le bot achète d’abord les plus fiables.</p>
    <input type="text" id="search" placeholder="Chercher (ex. Nvidia, SOL, or…)" value="${esc(search)}" oninput="onSearch(this.value)" style="width:100%;background:var(--card2);color:var(--txt);border:1px solid var(--line);border-radius:12px;padding:10px;font:inherit;margin-top:6px">
    <div class="subtabs">${[['all', 'Tout'], ['crypto', 'Cryptos'], ['stock', 'Bourse']].map(([k, l]) => `<button class="${kindFilter === k ? 'on' : ''}" onclick="kindFilter='${k}';showAll=false;render()">${l}</button>`).join('')}</div>
    <div class="list" id="rank-list">${rankRows()}</div>
    <p class="mut small">Ce sont des résultats passés : ils ne garantissent rien pour la suite.</p>
  </div>`;
}

// ---------- Actus ----------
function news() {
  const items = S.news.filter((n) => newsFilter === 'all' || (newsFilter === 'alerts' ? n.alert : n.coins.length));
  const w = S.whales;
  return `
  <h1>Actus</h1>
  <div class="card">
    <p class="mut small">Le bot lit les actus crypto, Yahoo Finance pour les actions et les posts de Trump toutes les ${S.cycleMinutes} min. Une mauvaise nouvelle sur un placement bloque ses achats 6 h ; une mauvaise nouvelle pour tout le marché bloque tous les achats 2 h. Une actu ne fait jamais acheter.</p>
    <div class="subtabs">${[['all', 'Toutes'], ['alerts', 'Alertes'], ['bot', 'Placements du bot']].map(([k, l]) => `<button class="${newsFilter === k ? 'on' : ''}" onclick="newsFilter='${k}';render()">${l}</button>`).join('')}</div>
    <div class="list">${items.slice(0, 30).map((n) => `<div class="news-item ${n.alert ? 'alert' : ''}"><div class="mut small">${esc(n.source)} · ${time(n.date)} ${n.coins.map((c) => `<span class="tf">${c}</span>`).join('')}</div><a href="${esc(n.link)}" target="_blank" rel="noopener noreferrer">${esc(n.title)}</a></div>`).join('') || '<p class="mut small">Rien pour l’instant.</p>'}</div>
  </div>
  <div class="card">
    <h2>Baleines crypto</h2>
    <p class="mut small">${w ? `Paris des ${w.traders} meilleurs traders d’Hyperliquid, ${ago(w.updatedAt)}. Pour info, ne déclenche rien.` : 'Chargement…'}</p>
    ${w ? `<div class="list">${w.coins.slice(0, 8).map((c) => { const r = c.totVal ? c.upVal / c.totVal : 0; return `<div class="whale"><div class="row between"><b>${esc(c.coin)}</b><span class="small ${r >= .5 ? 'up' : 'down'}">${Math.round(r * 100)} % à la hausse · ${nf(c.totVal / 1e6, 1)} M $</span></div><div class="bar" style="margin-top:6px"><i style="width:${r * 100}%"></i></div></div>`; }).join('')}</div>` : ''}
  </div>
  <div class="card">
    <h2>Posts de Trump</h2>
    <p class="mut small">Source non officielle (trumpstruth.org).</p>
    <div class="list">${S.trump.slice(0, 6).map((t) => `<div class="news-item ${t.alert ? 'alert' : ''}"><div class="mut small">${time(t.date)}</div><a href="${esc(t.link)}" target="_blank" rel="noopener noreferrer">${esc(t.title.slice(0, 240))}</a></div>`).join('') || '<p class="mut small">Rien pour l’instant.</p>'}</div>
  </div>`;
}

// ---------- Journal ----------
const LOG_COL = { achat: 'var(--green)', vente: 'var(--orange)', alerte: 'var(--red)', erreur: 'var(--mut)', attente: '#60a5fa', analyse: '#c084fc', budget: 'var(--yellow)', reglage: 'var(--yellow)', securite: '#34d399' };
function activity() {
  return `
  <h1>Journal du bot</h1>
  ${carnet()}
  <div class="card"><div class="row between"><span class="mut small">Dernier passage : ${S.lastCycle ? ago(S.lastCycle) : 'en cours…'}${S.busy ? ' · analyse en cours' : ''}</span>
    <button class="pill or" onclick="act('/api/refresh',{},'Analyse lancée')">Analyser maintenant</button></div>
    <p class="mut small">Chaque achat, vente et décision est écrit ici avec sa raison. 1 € ≈ ${S.eurUsd ? nf(S.eurUsd, 4) : '…'} $.</p></div>
  <div class="card"><div class="list">${S.log.map((l) => `<div class="log-item"><span class="mut small">${time(l.t)}</span><br><b style="color:${LOG_COL[l.type] || 'var(--mut)'}">${esc(l.type)}</b>${esc(l.msg)}</div>`).join('') || '<p class="mut small">Rien encore.</p>'}</div></div>`;
}

// ---------- Carnet d'entraînement ----------
function carnet() {
  const rows = S.carnet.map((p) => {
    const res = p.verdict == null
      ? `<span class="mut small">verdict dans ${Math.max(1, Math.ceil(7 - (Date.now() - p.t) / 86400000))} j</span>`
      : `<b class="${p.verdict ? 'up' : 'down'}">${p.verdict ? 'Bon pari ✓' : 'Raté ✗'}</b>`;
    return `<div class="pos"><div class="row between"><div><b>${esc(p.name)}</b>${kind(p.kind)} <span class="small">${p.dir === 'up' ? '↗ monte' : '↘ baisse'}</span>
      <div class="mut small">${time(p.t)} · lui ${p.ch == null ? '…' : pc(p.ch)} · S&P 500 ${p.spyCh == null ? '…' : pc(p.spyCh)}</div></div>
      <div style="text-align:right">${res}<br><button class="pill" aria-label="Supprimer ce pari" onclick="if(confirm('Supprimer ce pari ?'))act('/api/pari-del',{t:${p.t}},'Pari supprimé')">×</button></div></div>
      <div class="why">${esc(p.why)}</div></div>`;
  }).join('');
  const done = S.carnet.filter((p) => p.verdict != null), won = done.filter((p) => p.verdict).length;
  return `<div class="card"><h2>Carnet d’entraînement</h2>
    <p class="mut small">Parie qu’un placement va monter ou baisser, et écris pourquoi. Après 7 jours, il est comparé au S&P 500 : un pari « monte » est bon s’il fait mieux que le S&P 500. ${done.length ? `Score : <b>${won} / ${done.length}</b>.` : ''}</p>
    <input id="pari-sym" list="pari-list" placeholder="Placement (ex. MCD, BTC)" aria-label="Placement" style="width:100%">
    <datalist id="pari-list">${S.ranking.map((r) => `<option value="${esc(r.sym)}">${esc(r.name)}</option>`).join('')}</datalist>
    <textarea id="pari-why" rows="2" placeholder="Pourquoi ? (ex. résultats meilleurs que prévu, le secteur remonte…)" aria-label="Pourquoi" style="width:100%;margin-top:6px"></textarea>
    <div class="chips"><button class="chip" onclick="pari('up')">↗ Va monter</button><button class="chip" onclick="pari('down')">↘ Va baisser</button></div>
    ${rows || '<p class="mut small">Aucun pari pour l’instant.</p>'}</div>`;
}
function pari(dir) {
  const sym = $('#pari-sym').value.trim().toUpperCase(), why = $('#pari-why').value;
  act('/api/pari', { sym, dir, why }, 'Pari noté');
}

// ---------- Réglages ----------
function settings() {
  const st = S.settings, br = S.broker || {};
  const opt = (vals, cur, fmt) => vals.map((v) => `<option value="${v}" ${Math.abs(v - cur) < 1e-9 ? 'selected' : ''}>${fmt(v)}</option>`).join('');
  return `
  <h1>Réglages</h1>
  <div class="card">
    <h2>Règles du bot</h2>
    <div class="field"><span>Vendre si ça retombe de<div class="mut small">depuis son plus haut après l’achat</div></span>
      <select onchange="act('/api/settings',{trailing:Number(this.value)},'Règle changée')">${opt([0.1, 0.15, 0.2, 0.25, 0.3], st.trailing, (v) => `${Math.round(v * 100)} %`)}</select></div>
    <div class="field"><span>Placements en même temps<div class="mut small">le budget est partagé entre eux</div></span>
      <select onchange="act('/api/settings',{maxPositions:Number(this.value)},'Réglage changé')">${opt([1, 2, 3, 4, 5, 6], st.maxPositions, (v) => v)}</select></div>
    <div class="field"><span>Arrêt total si le budget perd<div class="mut small">depuis son plus haut, tout est vendu</div></span>
      <select onchange="act('/api/settings',{kill:Number(this.value)},'Réglage changé')">${opt([0.2, 0.3, 0.4, 0.5], st.kill, (v) => `${Math.round(v * 100)} %`)}</select></div>
    <div class="field"><span>Cryptos</span><button class="toggle ${st.crypto ? 'on' : ''}" onclick="act('/api/settings',{crypto:${!st.crypto}})"></button></div>
    <div class="field"><span>Bourse (actions US)</span><button class="toggle ${st.stocks ? 'on' : ''}" onclick="act('/api/settings',{stocks:${!st.stocks}})"></button></div>
    <div class="field"><span>Rotation automatique<div class="mut small">argent fictif : garde toujours les placements qui montent le plus régulièrement, remplace les autres après 5 jours</div></span><button class="toggle ${st.rotation ? 'on' : ''}" aria-label="Rotation automatique" onclick="act('/api/settings',{rotation:${!st.rotation}},'${st.rotation ? 'Rotation coupée' : 'Rotation activée'}')"></button></div>
    <div class="field"><span>Achats automatiques</span><button class="toggle ${S.autoBuy ? 'on' : ''}" onclick="act('/api/autobuy',{on:${!S.autoBuy}})"></button></div>
  </div>

  <div class="card">
    <h2>Où va l’argent</h2>
    <p class="small"><b>${esc(S.modeLabel)}</b></p>
    ${S.mode === 'sim' ? `<p class="mut small">Aucun compte branché : tout est simulé avec les vrais prix. Pour mettre de l’argent réel, suis le README : Coinbase pour les cryptos, Alpaca pour la bourse. Tu colles toi-même tes clés dans le fichier .env ; elles ne s’affichent jamais ici.</p>`
      : (br.parts || [{ kind: '', label: S.modeLabel, ...br }]).map((x) => x.missing
        ? `<div class="mut small" style="margin-top:6px">${x.kind === 'stock' ? 'Bourse' : 'Cryptos'} : aucun compte branché, le bot n’y achète rien.</div>`
        : x.ok ? `<div class="okbox" style="margin-top:6px">${esc(x.label)} · connecté · disponible ${nf(x.cash)} ${esc(x.currency)}${x.eur ? ` (+ ${nf(x.eur)} € pas encore convertis)` : ''}${x.cryptoOk ? ` · ${x.cryptoOk.length} cryptos achetables` : ''}</div>`
        : `<div class="warnbox" style="margin-top:6px">${esc(x.label)} · problème : ${esc(x.error || x.accountStatus || 'inconnu')}</div>`).join('')}
    ${S.real ? (S.liveArmed
      ? `<div class="warnbox" style="margin-top:10px"><b>Le bot passe de VRAIS ordres</b> avec ton argent, dans la limite de ${S.budgetEur} €.</div><button class="btn danger" style="margin-top:10px" onclick="act('/api/disarm',{},'Désarmé')">Désarmer (plus aucun ordre)</button>`
      : `<div class="warnbox" style="margin-top:10px">Avant d’armer : le bot peut perdre tout le budget. Les gains passés ne garantissent rien, et une chute brutale peut faire vendre bien en dessous de −${Math.round(st.trailing * 100)} %. Ne mets que de l’argent que tu peux perdre.<br><br>Pour armer, écris : <b>J'ACCEPTE DE PERDRE CET ARGENT</b></div>
         <div class="field"><input type="text" id="phrase" placeholder="phrase" style="flex:1"><button class="pill or" onclick="act('/api/arm-live',{phrase:$('#phrase').value},'Argent réel armé')">Armer</button></div>`) : ''}
  </div>
  <button class="btn ghost" onclick="if(confirm('Remettre le suivi à zéro ? (il faut d’abord avoir tout vendu)'))act('/api/reset',{},'Remis à zéro')">Remettre le suivi à zéro</button>
  <p class="mut small" style="margin-top:14px">Cette appli est un outil automatique, pas un conseil en investissement.</p>`;
}

function render() {
  if (!S) return;
  banner();
  if (['budget', 'phrase', 'search', 'pari-sym', 'pari-why'].includes(document.activeElement?.id)) return; // ne pas effacer une saisie en cours
  $('#view').innerHTML = { home, market, news, activity, settings }[tab]();
}

function go(t) {
  tab = t;
  document.querySelectorAll('#tabs button').forEach((x) => x.classList.toggle('on', x.dataset.tab === t));
  render(); window.scrollTo(0, 0);
}
$('#tabs').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) go(b.dataset.tab); });

// Ouvre directement un onglet, par exemple http://localhost:3000/#market
const startTab = location.hash.slice(1);
if (['home', 'market', 'news', 'activity', 'settings'].includes(startTab)) tab = startTab;
go(tab);
load();
setInterval(load, 10000);
