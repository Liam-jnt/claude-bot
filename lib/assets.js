// Ce que le bot peut acheter.
//  - Cryptos : chargées automatiquement depuis Coinbase (les plus échangées), voir setCryptoUniverse().
//  - Bourse : actions et fonds (ETF) américains listés ci-dessous. Ajoute ou retire des lignes librement.

// Cryptos de base, utilisées tant que la liste Coinbase n'est pas chargée.
const CRYPTO_BASE = [
  ['BTC', 'Bitcoin', ['bitcoin', 'btc']], ['ETH', 'Ethereum', ['ethereum', 'ether', 'eth']], ['SOL', 'Solana', ['solana']],
  ['XRP', 'XRP', ['xrp', 'ripple']], ['DOGE', 'Dogecoin', ['dogecoin', 'doge']], ['ADA', 'Cardano', ['cardano']],
  ['AVAX', 'Avalanche', ['avalanche', 'avax']], ['LINK', 'Chainlink', ['chainlink']], ['LTC', 'Litecoin', ['litecoin', 'ltc']],
  ['SUI', 'Sui', ['sui network', 'sui']], ['BNB', 'BNB', ['bnb', 'binance coin']], ['DOT', 'Polkadot', ['polkadot']],
  ['XLM', 'Stellar', ['stellar', 'xlm']], ['HBAR', 'Hedera', ['hedera', 'hbar']], ['NEAR', 'Near', ['near protocol']],
  ['UNI', 'Uniswap', ['uniswap']], ['AAVE', 'Aave', ['aave']], ['PEPE', 'Pepe', ['pepe']], ['SHIB', 'Shiba Inu', ['shiba inu', 'shib']],
  ['BCH', 'Bitcoin Cash', ['bitcoin cash', 'bch']], ['TON', 'Toncoin', ['toncoin', 'ton']], ['TAO', 'Bittensor', ['bittensor', 'tao']],
];

// [ticker, nom, mots pour repérer les actus]
const STOCKS = [
  // Géants de la tech
  ['AAPL', 'Apple', ['apple', 'aapl']], ['MSFT', 'Microsoft', ['microsoft', 'msft']], ['NVDA', 'Nvidia', ['nvidia', 'nvda']],
  ['AMZN', 'Amazon', ['amazon', 'amzn']], ['GOOGL', 'Alphabet (Google)', ['alphabet', 'google', 'googl']],
  ['META', 'Meta', ['meta platforms', 'facebook', 'instagram']], ['TSLA', 'Tesla', ['tesla', 'tsla']],
  ['AVGO', 'Broadcom', ['broadcom']], ['ORCL', 'Oracle', ['oracle']], ['NFLX', 'Netflix', ['netflix']],
  ['ADBE', 'Adobe', ['adobe']], ['CRM', 'Salesforce', ['salesforce']], ['IBM', 'IBM', ['ibm']], ['CSCO', 'Cisco', ['cisco']],
  ['INTC', 'Intel', ['intel']], ['AMD', 'AMD', ['amd']], ['QCOM', 'Qualcomm', ['qualcomm']], ['TXN', 'Texas Instruments', ['texas instruments']],
  ['MU', 'Micron', ['micron']], ['AMAT', 'Applied Materials', ['applied materials']], ['LRCX', 'Lam Research', ['lam research']],
  ['ARM', 'Arm Holdings', ['arm holdings']], ['TSM', 'TSMC', ['tsmc', 'taiwan semiconductor']], ['ASML', 'ASML', ['asml']],
  ['SMCI', 'Super Micro', ['super micro', 'supermicro']], ['DELL', 'Dell', ['dell']], ['ANET', 'Arista Networks', ['arista']],
  ['NOW', 'ServiceNow', ['servicenow']], ['INTU', 'Intuit', ['intuit']], ['PANW', 'Palo Alto Networks', ['palo alto networks']],
  ['CRWD', 'CrowdStrike', ['crowdstrike']], ['SNOW', 'Snowflake', ['snowflake']], ['PLTR', 'Palantir', ['palantir', 'pltr']],
  ['SHOP', 'Shopify', ['shopify']], ['UBER', 'Uber', ['uber']], ['ABNB', 'Airbnb', ['airbnb']], ['SPOT', 'Spotify', ['spotify']],
  ['PYPL', 'PayPal', ['paypal']], ['XYZ', 'Block (Square)', ['block inc', 'cash app']], ['RBLX', 'Roblox', ['roblox']],
  ['NET', 'Cloudflare', ['cloudflare']], ['DDOG', 'Datadog', ['datadog']], ['MDB', 'MongoDB', ['mongodb']], ['ZS', 'Zscaler', ['zscaler']],
  ['TTD', 'The Trade Desk', ['trade desk']], ['APP', 'AppLovin', ['applovin']], ['DUOL', 'Duolingo', ['duolingo']],
  ['SNAP', 'Snap', ['snapchat']], ['PINS', 'Pinterest', ['pinterest']], ['RDDT', 'Reddit', ['reddit']],
  ['U', 'Unity', ['unity software']], ['DOCU', 'DocuSign', ['docusign']], ['ZM', 'Zoom', ['zoom video']], ['SOFI', 'SoFi', ['sofi']],
  ['IONQ', 'IonQ', ['ionq']], ['RGTI', 'Rigetti', ['rigetti']], ['SOUN', 'SoundHound', ['soundhound']], ['AI', 'C3.ai', ['c3.ai']],
  ['CRWV', 'CoreWeave', ['coreweave']], ['NBIS', 'Nebius', ['nebius']], ['OKLO', 'Oklo', ['oklo']], ['RKLB', 'Rocket Lab', ['rocket lab']],
  ['ASTS', 'AST SpaceMobile', ['ast spacemobile']], ['HOOD', 'Robinhood', ['robinhood']], ['AFRM', 'Affirm', ['affirm holdings']],
  // Crypto en bourse
  ['COIN', 'Coinbase (action)', ['coinbase']], ['MSTR', 'Strategy (MicroStrategy)', ['microstrategy', 'michael saylor']],
  ['MARA', 'MARA Holdings', ['marathon digital', 'mara holdings']], ['RIOT', 'Riot Platforms', ['riot platforms']],
  ['CLSK', 'CleanSpark', ['cleanspark']], ['HUT', 'Hut 8', ['hut 8']], ['CRCL', 'Circle', ['circle internet']],
  // Finance
  ['JPM', 'JPMorgan', ['jpmorgan']], ['BAC', 'Bank of America', ['bank of america']], ['WFC', 'Wells Fargo', ['wells fargo']],
  ['GS', 'Goldman Sachs', ['goldman sachs']], ['MS', 'Morgan Stanley', ['morgan stanley']], ['C', 'Citigroup', ['citigroup', 'citi']],
  ['V', 'Visa', ['visa']], ['MA', 'Mastercard', ['mastercard']], ['AXP', 'American Express', ['american express', 'amex']],
  ['BRK-B', 'Berkshire Hathaway', ['berkshire']], ['BLK', 'BlackRock', ['blackrock']], ['SCHW', 'Charles Schwab', ['schwab']],
  // Santé
  ['LLY', 'Eli Lilly', ['eli lilly']], ['UNH', 'UnitedHealth', ['unitedhealth']], ['JNJ', 'Johnson & Johnson', ['johnson & johnson']],
  ['PFE', 'Pfizer', ['pfizer']], ['MRK', 'Merck', ['merck']], ['ABBV', 'AbbVie', ['abbvie']], ['NVO', 'Novo Nordisk', ['novo nordisk']],
  ['TMO', 'Thermo Fisher', ['thermo fisher']], ['AMGN', 'Amgen', ['amgen']], ['ISRG', 'Intuitive Surgical', ['intuitive surgical']],
  ['MRNA', 'Moderna', ['moderna']], ['HIMS', 'Hims & Hers', ['hims & hers', 'hims']],
  // Consommation
  ['WMT', 'Walmart', ['walmart']], ['COST', 'Costco', ['costco']], ['HD', 'Home Depot', ['home depot']], ['MCD', 'McDonald’s', ['mcdonald']],
  ['KO', 'Coca-Cola', ['coca-cola']], ['PEP', 'PepsiCo', ['pepsico']], ['PG', 'Procter & Gamble', ['procter']],
  ['NKE', 'Nike', ['nike']], ['SBUX', 'Starbucks', ['starbucks']], ['DIS', 'Disney', ['disney']], ['CMG', 'Chipotle', ['chipotle']],
  ['LULU', 'Lululemon', ['lululemon']], ['TGT', 'Target', ['target corp']], ['BKNG', 'Booking', ['booking holdings']],
  ['GME', 'GameStop', ['gamestop']], ['AMC', 'AMC', ['amc entertainment']], ['CVNA', 'Carvana', ['carvana']],
  // Industrie, énergie, auto
  ['BA', 'Boeing', ['boeing']], ['CAT', 'Caterpillar', ['caterpillar']], ['GE', 'GE Aerospace', ['ge aerospace']],
  ['LMT', 'Lockheed Martin', ['lockheed']], ['RTX', 'RTX (Raytheon)', ['raytheon']], ['DE', 'John Deere', ['deere']],
  ['UPS', 'UPS', ['united parcel']], ['XOM', 'ExxonMobil', ['exxon']], ['CVX', 'Chevron', ['chevron']], ['OXY', 'Occidental', ['occidental']],
  ['F', 'Ford', ['ford']], ['GM', 'General Motors', ['general motors']], ['RIVN', 'Rivian', ['rivian']], ['LCID', 'Lucid', ['lucid']],
  ['NIO', 'NIO', ['nio']], ['VST', 'Vistra', ['vistra']], ['CEG', 'Constellation Energy', ['constellation energy']],
  ['SMR', 'NuScale', ['nuscale']], ['ENPH', 'Enphase', ['enphase']], ['FSLR', 'First Solar', ['first solar']],
  // Chine et autres
  ['BABA', 'Alibaba', ['alibaba']], ['PDD', 'PDD (Temu)', ['pdd holdings', 'temu']], ['JD', 'JD.com', ['jd.com']],
  ['BIDU', 'Baidu', ['baidu']], ['MELI', 'MercadoLibre', ['mercadolibre']], ['SE', 'Sea Limited', ['sea limited']],
  ['T', 'AT&T', ['at&t']], ['VZ', 'Verizon', ['verizon']], ['TMUS', 'T-Mobile', ['t-mobile']],
  // Fonds (ETF)
  ['SPY', 'S&P 500 (ETF)', ['s&p 500', 's&p500']], ['QQQ', 'Nasdaq 100 (ETF)', ['nasdaq']], ['DIA', 'Dow Jones (ETF)', ['dow jones']],
  ['IWM', 'Russell 2000 (ETF)', ['russell 2000', 'small caps']], ['VTI', 'Marché US entier (ETF)', []],
  ['SMH', 'Semi-conducteurs (ETF)', ['semiconductor', 'chipmakers']], ['XLK', 'Tech US (ETF)', []], ['XLF', 'Banques US (ETF)', []],
  ['XLE', 'Énergie US (ETF)', []], ['XLV', 'Santé US (ETF)', []], ['ARKK', 'ARK Innovation (ETF)', ['cathie wood', 'ark invest']],
  ['GLD', 'Or (ETF)', ['gold price', 'prix de l’or']], ['SLV', 'Argent métal (ETF)', ['silver price']], ['USO', 'Pétrole (ETF)', ['oil price', 'crude']],
  ['TLT', 'Obligations US 20 ans (ETF)', ['treasury yields', 'bond yields']], ['EEM', 'Pays émergents (ETF)', []],
  ['EWJ', 'Japon (ETF)', ['nikkei']], ['FXI', 'Chine (ETF)', []], ['EWG', 'Allemagne (ETF)', ['dax']], ['EWQ', 'France (ETF)', ['cac 40']],
  ['IBIT', 'Bitcoin (ETF BlackRock)', ['bitcoin etf', 'ibit']], ['ETHA', 'Ethereum (ETF BlackRock)', ['ether etf', 'ethereum etf']],
  ['TQQQ', 'Nasdaq ×3 (ETF à levier)', []], ['SOXL', 'Semi-conducteurs ×3 (ETF à levier)', []],
];

const mk = (kind) => ([sym, name, words]) => ({ sym, kind, name, words: words.length ? words : [name.toLowerCase()] });

// Mots trop courants pour servir à repérer une crypto dans un titre d'actu.
const COMMON = new Set(['one', 'gas', 'ai', 'op', 'ton', 'pepe', 'useless', 'fight', 'light', 'pump', 'sky', 'ct', 'ritual', 'pearl', 'aero', 'near', 'sei', 'mon', 'drv', 'pons']);

export const ASSETS = [...CRYPTO_BASE.map(mk('crypto')), ...STOCKS.map(mk('stock'))];
export const bySym = {};
const reindex = () => { for (const k of Object.keys(bySym)) delete bySym[k]; for (const a of ASSETS) bySym[a.sym] = a; };
reindex();

// Remplace la liste des cryptos par celles de Coinbase (on garde les mots-clés connus pour les actus).
export function setCryptoUniverse(list) {
  const known = Object.fromEntries(CRYPTO_BASE.map(([s, , w]) => [s, w]));
  const cryptos = list.filter((c) => !STOCKS.some(([s]) => s === c.sym)).map((c) => {
    const nm = c.name.toLowerCase();
    const words = known[c.sym] || [nm, c.sym.toLowerCase()].filter((w) => w.length >= 3 && !COMMON.has(w));
    return { sym: c.sym, kind: 'crypto', name: c.name === 'Ether' ? 'Ethereum' : c.name, words };
  });
  const stocks = ASSETS.filter((a) => a.kind === 'stock');
  ASSETS.splice(0, ASSETS.length, ...cryptos, ...stocks);
  reindex();
}

// Frais estimés par ordre (courtier + écart achat/vente), utilisés en simulation et dans les tests sur l'historique.
export const FEES = { crypto: 0.0025, stock: 0.0005 };

const escRe = (w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// Quels placements une phrase cite-t-elle ?
export function assetsIn(text) {
  return ASSETS.filter((a) => a.words.some((w) => new RegExp(`(^|[^a-z0-9])${escRe(w)}([^a-z0-9]|$)`, 'i').test(text))).map((a) => a.sym);
}
