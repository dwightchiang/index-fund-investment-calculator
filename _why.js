const fs=require("fs");
const html=fs.readFileSync("index.html","utf8");
function slice(a,b){const i=html.indexOf(a),j=html.indexOf(b,i+1);
  if(i<0||j<0) throw new Error("切不出来："+a); return html.slice(i,j);}
const {MARKET_SRC,CLOSED_SRC,DCA_SRC}=require("./tools/_deps.js");
const SPOT_SRC=slice("function spotQuote","async function loadPercentiles");
const HOST_SRC=slice("function hasQuote","\n/* ---------- 计算");
const SRC=MARKET_SRC+CLOSED_SRC+DCA_SRC+SPOT_SRC+HOST_SRC;

const NOW=new Date(2026,11,9,13,52,0);
const RealDate=Date;
function FakeDate(...a){ if(!a.length) return new RealDate(NOW.getTime()); return new RealDate(...a); }
FakeDate.now=()=>NOW.getTime(); FakeDate.prototype=RealDate.prototype;

const SPOT={items:{
  "931719":{name:"CS电池",date:"2026-12-08",close:2587.66,pct:1.06,src:"中证官网"},
  "H11136":{name:"中国互联网",date:"2026-12-07",close:3156.96,pct:1.55,src:"中证官网"},
  "980138":{name:"存储芯片",date:"2026-12-08",close:2081.73,pct:3.12,src:"东财"},
}};
const M=new Function("Date","SPOT","quotes","num",
  SRC+"\nreturn {spotQuote,hasQuote,chgOf,needFreshQuote,dcaFresh,inDcaWindow};")(
  FakeDate,SPOT,{},v=>(v===""||v==null?null:+v));

console.log("时间 13:52（A股交易中）");
console.log("needFreshQuote:",M.needFreshQuote());
console.log("inDcaWindow:",M.inDcaWindow());
console.log();
for(const code of ["931719","H11136","980138"]){
  const q=M.spotQuote(code);
  console.log("--- "+code+" ---");
  console.log("  spotQuote → "+(q?JSON.stringify(q):"null（已拒绝）"));
  if(q){
    const tsMs=(q.ts===undefined||q.ts===null||q.ts==="")?0:+q.ts;
    const quote={price:q.price,pct:q.pct,date:q.date,ts:tsMs,at:NOW.getTime()};
    console.log("  ts =",tsMs);
    console.log("  dcaFresh →",JSON.stringify(M.dcaFresh(quote)));
    console.log("  hasQuote →",M.hasQuote({code}));
  }
  console.log();
}
