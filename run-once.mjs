// Un seul passage du bot, puis arrêt : utilisé par GitHub Actions toutes les 15 min.
// Toujours en argent fictif (aucune clé sur GitHub). Écrit l'état pour le site : site/state.json.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Bot } from './lib/bot.js';
import { SimBroker } from './lib/brokers.js';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const bot = new Bot(path.join(ROOT, 'data', 'state-v2.json'), new SimBroker());
const t0 = Date.now();
await bot.cycle();
const out = path.join(ROOT, 'site');
fs.rmSync(out, { recursive: true, force: true });
fs.cpSync(path.join(ROOT, 'public'), out, { recursive: true });
fs.writeFileSync(path.join(out, 'state.json'), JSON.stringify({ ...bot.view(), busy: false, readOnly: true }));
console.log(`Passage fait en ${Math.round((Date.now() - t0) / 1000)} s · ${bot.s.lastError || 'ok'}`);
process.exit(0);
