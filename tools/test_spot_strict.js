// 严格模式验证：非当日 spot 数据必须被完全拒绝
const fs = require("fs");
const html = fs.readFileSync("index.html", "utf8");

let bad = 0, pass = 0;
const ok = (n, c, e) => { c ? pass++ : bad++;
  console.log(`${c ? "✓" : "✗"} ${n}` + (c || !e ? "" : `\n    ${e}`)); };

// 抽出 spotQuote 单独跑
const fnSrc = html.slice(html.indexOf("function spotQuote"),
                         html.indexOf("async function loadPercentiles"));
const make = (SPOT) => new Function("SPOT", fnSrc + "\nreturn spotQuote;")(SPOT);

const today = (() => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`;
})();
const yesterday = (() => {
  const d = new Date();
  d.setDate(d.getDate() - 1);
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`;
})();

console.log("--- 严格模式：只接受当天数据 ---");
console.log(`  今天=${today}  昨天=${yesterday}\n`);

// ① 昨天数据 → 必须返回 null
{
  const q = make({ items: { "931139": { name:"CS消费50", date: yesterday, close: 15573.8, pct: 2.49 } } });
  const got = q("931139");
  ok("★ 昨天的数据 → 返回 null（拒绝）", got === null, JSON.stringify(got));
}

// ② 今天数据 → 正常返回
{
  const q = make({ items: { "931139": { name:"CS消费50", date: today, close: 15573.8, pct: 2.49 } } });
  const got = q("931139");
  ok("★ 今天的数据 → 正常返回", got && got.price === 15573.8, JSON.stringify(got));
  if (got) {
    ok("  src 标注为中证官网", got.src === "中证官网", got.src);
    ok("  prev 反推正确", Math.abs((got.price/got.prev - 1) * 100 - 2.49) < 0.001);
    ok("  不再有 staleDay 字段", got.staleDay === undefined, String(got.staleDay));
  }
}

// ③ 更早的历史数据 → 也拒绝
{
  const q = make({ items: { "931139": { name:"CS消费50", date: "2026-01-01", close: 5000, pct: 9.9 } } });
  ok("★ 很久以前的数据 → 拒绝", q("931139") === null);
}

// ④ 缺日期 → 拒绝
{
  const q = make({ items: { "931139": { name:"CS消费50", close: 15573.8, pct: 2.49 } } });
  ok("★ 没有 date 字段 → 拒绝", q("931139") === null);
}

// ⑤ 字段缺失 → 拒绝
{
  const q = make({ items: { "931139": { name:"CS消费50", date: today, close: 15573.8 } } });
  ok("★ 没有 pct → 拒绝", q("931139") === null);
  const q2 = make({ items: { "931139": { name:"CS消费50", date: today, pct: 2.49 } } });
  ok("★ 没有 close → 拒绝", q2("931139") === null);
}

// ⑥ 不存在的代码
{
  const q = make({ items: {} });
  ok("空数据 → 拒绝", q("931139") === null);
}

// ============ 优先级：spot 不能抢实时源 ============
console.log("\n--- 优先级：spot 排在实时源之后 ---");
// 只看 fetchQuote 函数体内部的顺序
const fqStart = html.indexOf("async function fetchQuote");
const fqEnd = html.indexOf("const dlgDiag");
const fq = html.slice(fqStart, fqEnd);
const d2 = fq.indexOf("await fetchDirect(key)");
const p2 = fq.indexOf("await fetchAPI(key)");
const w2 = fq.indexOf("await fetchViaProxy(key)");
const s2 = fq.indexOf("const sp = spotQuote(key);");
const l2 = fq.indexOf("const last=lastGood[key]");

ok("★ 顺序：直连 → 本地代理 → Worker → spot → 上次价",
   d2 >= 0 && d2 < p2 && p2 < w2 && w2 < s2 && s2 < l2,
   `direct=${d2} api=${p2} worker=${w2} spot=${s2} lastGood=${l2}`);
ok("★ spot 的注释说明「只接受当天」",
   html.includes("只接受**当天**的数据") || html.includes("只接受"));
ok("★ 代码里有明确的拒绝逻辑", /if\(d8 !== today8\) return null;/.test(html));

console.log(`\n${bad ? `${bad} 项不符合预期（通过 ${pass}）` : `全部通过（${pass} 项）`}`);
process.exit(bad ? 1 : 0);
