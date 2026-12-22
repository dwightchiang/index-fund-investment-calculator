// 验证两件事：
//  ① 恒生科技拿到 min_pct 后，分位格显示文字而不是空输入框
//  ② 清单里同时有 HS2083 和 HSTECH 时，合并成一条
const fs = require("fs");
const vm = require("vm");

const html = fs.readFileSync("index.html", "utf8");
const code = html.match(/<script>([\s\S]*?)<\/script>/)[1];

class Cls {
  constructor(){ this.s=new Set(); }
  add(c){this.s.add(c);} remove(c){this.s.delete(c);}
  toggle(c,v){ v?this.s.add(c):this.s.delete(c); }
  contains(c){ return this.s.has(c); }
}
class El {
  constructor(tag="DIV"){
    this.tagName=tag; this.value=""; this.textContent=""; this.innerHTML="";
    this.dataset={}; this.style={}; this.classList=new Cls(); this.children=[];
  }
  addEventListener(){} removeEventListener(){}
  appendChild(c){this.children.push(c);return c;} remove(){}
  closest(){return null;} querySelector(){return null;} querySelectorAll(){return [];}
  setAttribute(){} getAttribute(){return null;} focus(){} click(){}
  select(){} setSelectionRange(){} showModal(){} close(){}
  getBoundingClientRect(){return {top:0,left:0,width:0,height:0};}
}
const cache=new Map(), store=new Map();
const sandbox = {
  console,
  document: {
    querySelector(s){ if(!cache.has(s)) cache.set(s,new El()); return cache.get(s); },
    querySelectorAll(){return [];}, createElement(t){return new El(t.toUpperCase());},
    addEventListener(){}, get activeElement(){return null;}, visibilityState:"visible",
    head:{appendChild(){}}, body:new El("BODY"),
    documentElement:{style:{setProperty(){}}},
  },
  window:{addEventListener(){}},
  location:{pathname:"/index.html",hash:"",hostname:"127.0.0.1",origin:"http://127.0.0.1"},
  navigator:{clipboard:{writeText:async()=>{}},userAgent:"node"},
  localStorage:{getItem:k=>store.has(k)?store.get(k):null,
                setItem:(k,v)=>store.set(k,String(v)),removeItem:k=>store.delete(k)},
  fetch:()=>Promise.reject(new Error("offline")),
  setTimeout,clearTimeout,setInterval:()=>{},clearInterval,
  alert:()=>{},confirm:()=>true,prompt:()=>null,
  Request,Response,Headers,URL,TextEncoder,TextDecoder,AbortController,
  btoa:s=>Buffer.from(s,"binary").toString("base64"),
  atob:s=>Buffer.from(s,"base64").toString("binary"),
  ResizeObserver:class{observe(){}},
};
sandbox.window=Object.assign({addEventListener(){}},sandbox);
sandbox.globalThis=sandbox;
vm.createContext(sandbox);
vm.runInContext(code, sandbox, {filename:"inline"});

let bad=0, pass=0;
const check=(n,c,e)=>{ c?pass++:bad++;
  console.log(`${c?"✓":"✗"} ${n}`+(c||!e?"":`\n    ${e}`)); };

// ---------- ① 分位显示 ----------
console.log("--- ① 拿到 min_pct 后显示文字 ---");
// 用「今天」当数据日期：bfwFresh 要求 date >= 最近已收盘交易日，
// 写死某一天会在换日后失效（这个测试就因此挂过一次）。
const TODAY = (() => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`;
})();
vm.runInContext(`
  BFW = { updated:"x", items:{ HSTECH:{ name:"恒生科技", code:"HSTECH", date:"${TODAY}",
      pe_pct:1.5, pb_pct:0.3, ps_pct:0.1, min_pct:0.1, min_which:"PS", point:3469.14 } } };
  quotes = { HSTECH:{ pct:-1.38, price:3469.14, date:"20261204", ts: Date.now(), src:"腾讯" } };
  // 造一行恒生科技（测试环境里启动迁移已经跑过，不会自动追加）
  state.list1 = state.list1.filter(x => !["HS2083","HSTECH"].includes(String(x.code).toUpperCase()));
  if(Array.isArray(state.order)) state.order = state.order.filter(c => !["HS2083","HSTECH"].includes(c));
  state.list1.unshift({ id:"hs-test", code:"HSTECH", name:"恒生科技", bfw:"HSTECH",
                        min:"", unit:10, pe:"", pb:"", mpct:"" });
  state.order = ["HSTECH"].concat(state.order || []);
`, sandbox);

const rendered = vm.runInContext(`
  (function(){
    renderSec1();
    return document.querySelector("#list1").innerHTML;
  })()
`, sandbox);

// 只看恒生科技那一行（渲染结果里有很多行，第一行是纳斯达克100）
const rowHtml = (function(){
  const parts = rendered.split('<div class="row ');
  for (const p of parts) {
    if (p.includes("恒生科技")) return '<div class="row ' + p;
  }
  return "";
})();
console.log("  恒生科技行长度:", rowHtml.length);

check("★ 渲染结果里有分位数字 0.1%（baifenwei PE/PB/PS 三者最低）", rowHtml.includes("0.1%"),
      (rowHtml.match(/pcttxt[^>]*>([^<]*)/) || [])[1] || rowHtml.slice(0, 300));
check("★ 分位格是文字（pcttxt）而不是 input",
      /class="chg flat pcttxt"[^>]*>\s*0\.1%/.test(rowHtml),
      (rowHtml.match(/<div class="chg[^>]*>[^<]*/) || [])[0] || rowHtml.slice(0, 300));
check("有 data-editmin（点一下可手填覆盖）", rowHtml.includes("data-editmin"));

// 金额应该是 (5−0.1+1.38)*10 = 62.8 → round 63
check("★ 金额 ¥63（分位 0.1 + 跌 1.38% → 6.28 × 10, round 63）", rowHtml.includes("¥63"),
      (rowHtml.match(/class="amt[^"]*">([^<]*)/) || [])[1]);

// 没有数据时应该回到输入框
vm.runInContext(`BFW = { updated:"x", items:{} };`, sandbox);
const noData = vm.runInContext(`(function(){ renderSec1(); return document.querySelector("#list1").innerHTML; })()`, sandbox);
check("★ 没有分位数据 → 退回输入框", /data-k="min"/.test(noData),
      (noData.match(/<input[^>]*data-k="min"[^>]*>/g)||[]).slice(0,1).join(""));

// 数据过期（date 不是最近已收盘交易日）→ 也用输入框
vm.runInContext(`
  BFW = { updated:"x", items:{ HSTECH:{ name:"恒生科技", code:"HSTECH", date:"2020-01-01",
      min_pct:0.1 } } };
`, sandbox);
const stale = vm.runInContext(`(function(){ renderSec1(); return document.querySelector("#list1").innerHTML; })()`, sandbox);
check("★ 数据过期（2020-01-01）→ 退回输入框", /data-k="min"/.test(stale));

// ---------- ② 去重 ----------
console.log("\n--- ② 合并重复的恒生科技 ---");
const dedupResult = vm.runInContext(`
  (function(){
    state.list1 = [
      { id:"a", code:"399997", name:"中证白酒", min:"", unit:10, pe:"", pb:"", mpct:"" },
      { id:"b", code:"HS2083", name:"恒生科技指数", min:"", unit:10, pe:"", pb:"", mpct:"" },
      { id:"c", code:"HSTECH", name:"恒生科技", min:"", unit:10, pe:"", pb:"", mpct:"", bfw:"HSTECH" },
      { id:"d", code:"000922", name:"中证红利", min:"", unit:10, pe:"", pb:"", mpct:"" },
    ];
    state.order = ["399997","HS2083","HSTECH","000922"];
    state.bfwDedupVer = 0;
    dedupHstechRows();
    return { codes: state.list1.map(x=>x.code), names: state.list1.map(x=>x.name), order: state.order };
  })()
`, sandbox);
console.log("  去重后:", JSON.stringify(dedupResult.names));
check("★ 两条合并成一条", dedupResult.codes.filter(c=>["HS2083","HSTECH"].includes(c)).length === 1,
      JSON.stringify(dedupResult.codes));
check("★ 留下的是 BFW 行（有自动分位的那条）", dedupResult.codes.includes("HSTECH"),
      JSON.stringify(dedupResult.codes));
check("★ 其它行不受影响", dedupResult.codes.includes("399997") && dedupResult.codes.includes("000922"));
check("★ order 里也去掉了重复", dedupResult.order.filter(c=>["HS2083","HSTECH"].includes(c)).length === 1,
      JSON.stringify(dedupResult.order));
check("★ 名字统一成「恒生科技」",
      dedupResult.names.filter(n=>n.includes("恒生科技")).length === 1 &&
      dedupResult.names.includes("恒生科技"),
      JSON.stringify(dedupResult.names));

// 只有老行 HS2083 时 → 就地改造，不新增
const onlyOld = vm.runInContext(`
  (function(){
    state.list1 = [
      { id:"b", code:"HS2083", name:"恒生科技指数", min:"3.2", unit:10, pe:"", pb:"", mpct:"" },
    ];
    state.order = ["HS2083"];
    state.bfwDedupVer = 0;
    dedupHstechRows();
    return { codes: state.list1.map(x=>x.code), row: state.list1[0] };
  })()
`, sandbox);
check("★ 只有老行 → 就地改造成 BFW 行，不新增",
      onlyOld.codes.length === 1 && onlyOld.row.bfw === "HSTECH",
      JSON.stringify({codes: onlyOld.codes, bfw: onlyOld.row.bfw}));
check("★ 改造时保留用户手填的分位",
      onlyOld.row.min === "3.2", String(onlyOld.row.min));
check("★ 名字改成「恒生科技」", onlyOld.row.name === "恒生科技", onlyOld.row.name);

console.log(`\n${bad?`${bad} 项不符合预期（通过 ${pass}）`:`全部通过（${pass} 项）`}`);
process.exit(bad?1:0);
