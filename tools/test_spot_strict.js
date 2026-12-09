// spotQuote 的日期规则（2026-12-09 修正：按「今天是否开过盘」判断）
const fs = require("fs");
const html = fs.readFileSync("index.html", "utf8");
const { MARKET_SRC, CLOSED_SRC } = require("./_deps.js");

let bad = 0, pass = 0;
const ok = (n, c, e) => { c ? pass++ : bad++;
  console.log(`${c ? "✓" : "✗"} ${n}` + (c || !e ? "" : `\n    ${e}`)); };
const eq = (n, g, w) => { const s = JSON.stringify(g) === JSON.stringify(w);
  s ? pass++ : bad++;
  console.log(`${s ? "✓" : "✗"} ${n}` + (s ? "" : `\n    got=${JSON.stringify(g)}\n    want=${JSON.stringify(w)}`)); };

function slice(a, b) {
  const i = html.indexOf(a), j = html.indexOf(b, i + 1);
  if (i < 0 || j < 0) throw new Error("切不出来：" + a);
  return html.slice(i, j);
}

const fnSrc = slice("function spotQuote", "async function loadPercentiles");
// 把 marketOpenedToday 也从页面里取出来（它在 spotQuote 内部定义）
const depSrc = MARKET_SRC + CLOSED_SRC;
const make = (SPOT) => new Function("SPOT", depSrc + "\n" + fnSrc +
                                    "\nreturn spotQuote;")(SPOT);

// 计算「现在该用哪天」
function shift(n) {
  const d = new Date();
  d.setDate(d.getDate() - n);
  const p = (x) => String(x).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth()+1)}-${p(d.getDate())}`;
}
const now = new Date();
const hm = now.getHours() * 60 + now.getMinutes();
const wd = now.getDay();
const aOpened = wd >= 1 && wd <= 5 && hm >= 570;

console.log(`现在 ${now.toLocaleString("zh-CN",{hour12:false})}`);
console.log(`  A股今天开过盘 = ${aOpened}\n`);

const Q = (date, pct) => ({ items: { "931139": { name:"CS消费50", date, close: 15573.8, pct, src:"中证官网" } } });

if (aOpened) {
  // —— 今天已开过盘：必须用今天的数据
  const today = shift(0);
  const q = make(Q(today, 2.49))("931139");
  ok(`★ 今天已开盘 → ${today} 的数据被接受`, !!q, JSON.stringify(q));
  if (q) {
    eq("  src 保留真实来源", q.src, "中证官网·预写");
    eq("  date 是数据日", q.date, today.replace(/-/g, ""));
    ok("  prev 反推自洽", Math.abs((q.price/q.prev - 1)*100 - 2.49) < 0.001);
  }
  eq("★ 昨天的数据被拒绝（今天已开盘，要今天的）",
     make(Q(shift(1), 1.55))("931139"), null);
} else {
  // —— 今天还没开盘：用最近已收盘交易日
  const closed = (() => {
    const d = new Date();
    if (!(wd >= 1 && wd <= 5 && hm >= 970)) {
      d.setDate(d.getDate() - 1);
      while (d.getDay() === 0 || d.getDay() === 6) d.setDate(d.getDate() - 1);
    }
    const p = (x) => String(x).padStart(2, "0");
    return `${d.getFullYear()}-${p(d.getMonth()+1)}-${p(d.getDate())}`;
  })();
  const q = make(Q(closed, 2.49))("931139");
  ok(`★ 今天未开盘 → ${closed}（最近已收盘）被接受`, !!q, JSON.stringify(q));
  eq("★ 更旧的数据被拒绝", make(Q(shift(5), 9.9))("931139"), null);
}

// 字段缺失 → 拒绝
const d0 = shift(0);
eq("★ 没 date → 拒绝", make({ items: { "931139": { close: 1, pct: 1 } } })("931139"), null);
eq("★ 没 pct → 拒绝", make({ items: { "931139": { date: d0, close: 1 } } })("931139"), null);
eq("★ 没 close → 拒绝", make({ items: { "931139": { date: d0, pct: 1 } } })("931139"), null);
eq("★ 空数据 → 拒绝", make({ items: {} })("931139"), null);

// 源码
console.log("\n--- 源码 ---");
ok("★ 有 marketOpenedToday（今天是否开过盘）",
   html.includes("const marketOpenedToday = (mkt, now)=>{"));
ok("★ want8 用 marketOpenedToday 判断",
   /const want8 = marketOpenedToday\(codeMkt\) \?/.test(html));
ok("★ 注释记录了「11:30 早盘收盘后用了昨天数据」的坑",
   html.includes("11:30 早盘收盘"));
ok("★ spotQuote 标注 spotDate", html.includes("spotDate: d8"));
ok("★ cacheOk 也有 mktOpened", /const mktOpened = \(c\)=>\{/.test(html));

console.log(`\n${bad ? `${bad} 项不符合预期（通过 ${pass}）` : `全部通过（${pass} 项）`}`);
process.exit(bad ? 1 : 0);
