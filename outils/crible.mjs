// Trie les placements qui montent régulièrement (lecture seule). Usage : node outils/crible.mjs DIS MCD ...
// Les tickers donnés en plus sont affichés en « ref », même s'ils ne passent pas le tri.
import {Bot} from '../lib/bot.js'; import * as B from '../lib/brokers.js';
const b=new Bot('', new B.SimBroker()); b.save = () => {}; b.s.autoBuy=false; await b.cycle();
const rows=[];
for(const [sym,o] of Object.entries(b.series)){const d=o[1],c=d.c,n=c.length;if(n<400)continue;
 const r=k=>c[n-1]/c[n-1-k]-1; const ret=[];for(let i=n-280;i<n;i++)ret.push(Math.log(c[i]/c[i-1]));
 const m=ret.reduce((a,x)=>a+x,0)/ret.length;const vol=Math.sqrt(ret.reduce((a,x)=>a+(x-m)**2,0)/ret.length*7*252);
 const ma=c.slice(n-350).reduce((a,x)=>a+x,0)/350;const hi=Math.max(...c.slice(n-420));
 rows.push({sym,m1:r(147),m2:r(Math.min(n-2,294)),s1:r(35),vol,ma:c[n-1]/ma-1,dd:c[n-1]/hi-1,n});}
const p=x=>(x*100).toFixed(0);
const ok=rows.filter(x=>x.ma>0&&x.m2>0&&x.m1>0&&x.dd>-.08).sort((a,b)=>b.m2/b.vol-a.m2/a.vol);
console.log('total',rows.length,'retenus',ok.length);
for(const x of ok.slice(0,32))console.log(x.sym,'2mois',p(x.m2),'1mois',p(x.m1),'sem',p(x.s1),'vol',p(x.vol),'sousplushaut',p(x.dd),'n',x.n);
for(const s of ['SPY', ...process.argv.slice(2)])console.log('ref',JSON.stringify(rows.find(x=>x.sym===s)));
process.exit(0)
