import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Bot, CONFIG } from './lib/bot.js';
import { makeBroker } from './lib/brokers.js';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 3000;
// Les clés Alpaca sont lues dans .env (jamais renvoyées à l'appli). Sans clés : simulation.
const broker = makeBroker(process.env);
const bot = new Bot(path.join(ROOT, 'data', 'state-v2.json'), broker);

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json' };

function send(res, code, body) {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
}

async function readBody(req) {
  let raw = '';
  for await (const chunk of req) { raw += chunk; if (raw.length > 10000) throw new Error('Requête trop grosse'); }
  return raw ? JSON.parse(raw) : {};
}

const ACTIONS = {
  '/api/budget': (b) => bot.setBudget(Number(b.eur)),
  '/api/autobuy': (b) => bot.setAutoBuy(b.on),
  '/api/settings': (b) => bot.setSettings(b),
  '/api/arm-live': (b) => bot.armLive(b.phrase),
  '/api/disarm': () => bot.disarm(),
  '/api/resume': () => bot.resume(),
  '/api/reset': () => bot.reset(),
  '/api/sell': (b) => bot.manualSell(String(b.sym)),
  '/api/choix': (b) => bot.setChoix(b.choix),
  '/api/pari': (b) => bot.addPari(b),
  '/api/pari-del': (b) => bot.delPari(b.t),
  '/api/refresh': () => { bot.cycle(); },
};

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  try {
    if (url.pathname.startsWith('/api/') && req.method === 'POST') {
      // Protection : seules les pages de l'appli elle-même peuvent envoyer des ordres.
      const origin = req.headers.origin;
      // Sur le serveur, la page arrive par Tailscale sous son propre nom : on accepte aussi la même adresse que la page.
      let ok = !origin;
      if (origin) try { const h = new URL(origin).host; ok = ok || /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(h) || h === req.headers.host || h === req.headers['x-forwarded-host']; } catch { ok = false; }
      if (!ok) return send(res, 403, { error: 'Origine refusée' });
    }
    if (url.pathname === '/api/state' && req.method === 'GET') return send(res, 200, { ...bot.view(), busy: bot.running });
    if (ACTIONS[url.pathname] && req.method === 'POST') {
      await ACTIONS[url.pathname](await readBody(req));
      return send(res, 200, { ...bot.view(), busy: bot.running });
    }
    const file = path.normalize(path.join(ROOT, 'public', url.pathname === '/' ? 'index.html' : url.pathname));
    if (!file.startsWith(path.join(ROOT, 'public'))) return send(res, 403, { error: 'Interdit' });
    fs.readFile(file, (err, buf) => {
      if (err) return send(res, 404, { error: 'Introuvable' });
      res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
      res.end(buf);
    });
  } catch (e) {
    send(res, 400, { error: e.message });
  }
});

// Écoute seulement sur ce PC (pas visible depuis le réseau).
server.listen(PORT, '127.0.0.1', () => {
  console.log(`Claude Bot · ${broker.label} → http://localhost:${PORT}`);
  if (broker.real) console.log('ARGENT RÉEL : aucun ordre tant que tu n’as pas armé le bot dans l’appli (onglet Réglages).');
  bot.cycle();
  setInterval(() => bot.cycle(), CONFIG.cycleMinutes * 60000);
});
