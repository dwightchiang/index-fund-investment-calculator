// 严格模式（2026-12-09 修正版）：接受「最近一个已收盘交易日」的数据
// 规则：
//   盘中  → 只认「今天」的数据（需要当日涨跌）
//   收盘后 → 认「最近已收盘交易日」（跨零点不会把昨天的数据作废）
const fs = require("fs");
const html = fs.readFileSync("index.html", "utf8");

let bad = 0, pass = 0;
const ok = (n, c, e) => { c ? pass++ : bad++;
  console.log(`${c ? "✓" : "✗"} ${n}` + (c || !e ? "" : `\n    ${e}`)); };
const eq = (n, g, w) => { const s = JSON.stringify(g) === JSON.stringify(w);
  s ? pass++ : bad++;
  console.log(`${s ? "✓" : "✗"} ${n}` + (s ? "" : `\n    got=${JSON.stringify(g)}\n    want=${JSON.stringify(w)}`)); };

const fnSrc = html.slice(html.indexOf("function spotQuote"),
                         html.indexOf("async function loadPercentiles"));
const depSrc = `
function lastClosedTradingYmdDash(now){
  const d = new Date(now || Date.now());
  const hm = d.getHours()*100 + d.getMinutes();
  const isWeekday = d.getDay()>=1 && d.getDay()<=5;
  const iso = x => x.getFullYear()+"-"+String(x.getMonth()+1).padStart(2,"0")+"-"+String(x.getDate()).padStart(2,"0");
  if(isWeekday && hm >= 1610) return iso(d);
  d.setDate(d.getDate()-1);
  while(d.getDay()===0 || d.getDay()===6) d.setDate(d.getDate()-1);
  return iso(d);
}
function tradingNow(){
  const d = new Date();
  if(d.getDay()===0 || d.getDay()===6) return false;
  const m = d.getHours()*60 + d.getMinutes();
  return (m >= 570 && m <= 690) || (m >= 780 && m <= 900);
}
`;
const make = (SPOT) => new Function("SPOT", depSrc + "\n" + fnSrc +
                                    "\nreturn spotQuote;")(SPOT);

// 计算期望日期
function shift(n) {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`;
}
const now = new Date();
const hm = now.getHours()*100 + now.getMinutes();
const isWeekday = now.getDay() >= 1 && now.getDay() <= 5;
const inSession = isWeekday && ((hm >= 930 && hm <= 1130) || (hm >= 1300 && hm <= 1500));

// 「最近已收盘交易日」= 收盘后是今天，否则退到上一个工作日
let closed;
if (isWeekday && hm >= 1610) closed = shift(0);
else {
  const d = new Date();
  d.setDate(d.getDate() - 1);
  while (d.getDay() === 0 || d.getDay() === 6) d.setDate(d.getDate() - 1);
  closed = `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`;
}

console.log(`现在 ${now.toLocaleString("zh-CN",{hour12:false})}`);
console.log(`  盘中=${inSession}  最近已收盘交易日=${closed}\n`);

// ============ 行为验证 ============
const QUOTE = (date, pct) => ({ items: { "931139": { name:"CS消费50", date, close: 15573.8, pct } } });

// ① 最近已收盘交易日的数据 → 收盘后应该接受
if (!inSession) {
  const q = make(QUOTE(closed, 2.49))("931139");
  ok(`★ 收盘后，${closed} 的数据 → 接受`, !!q, JSON.stringify(q));
  if (q) {
    eq("  src 标注真实来源", q.src, "spot·预写");
    eq("  date 是数据日", q.date, closed.replace(/-/g, ""));
    ok("  prev 反推自洽",
       Math.abs((q.price / q.prev - 1) * 100 - 2.49) < 0.001);
  }
}

// ② 更旧的数据 → 拒绝
{
  const older = (() => {
    const d = new Date(closed + "T12:00:00");
    d.setDate(d.getDate() - 5);
    return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`;
  })();
  ok(`★ 更旧的数据（${older}）→ 拒绝`, make(QUOTE(older, 9.9))("931139") === null);
}

// ③ 盘中：只认今天
if (inSession) {
  eq("★ 盘中，昨天的数据 → 拒绝", make(QUOTE(shift(1), 2.49))("931139"), null);
}

// ④ 字段缺失 → 拒绝
eq("★ 没 date → 拒绝", make({ items: { "931139": { close: 1, pct: 1 } } })("931139"), null);
eq("★ 没 pct → 拒绝", make({ items: { "931139": { date: closed, close: 1 } } })("931139"), null);
eq("★ 没 close → 拒绝", make({ items: { "931139": { date: closed, pct: 1 } } })("931139"), null);
eq("★ 空数据 → 拒绝", make({ items: {} })("931139"), null);

// ============ 源码 ============
console.log("\n--- 源码 ---");
ok("★ 用 lastClosedTradingYmdDash 算期望日期",
   /const closed8 = \(\(\)=>\{[\s\S]{0,120}lastClosedTradingYmdDash\(\)/.test(html));
ok("★ 盘中用今天，收盘后用最近已收盘日",
   /const want8 = tradingNow\(\) \?/.test(html));
ok("★ 有明确的比较", /if\(d8 !== want8\) return null;/.test(html));
ok("★ 注释记录了跨零点的坑",
   html.includes("0 点一过"));
ok("★ spotQuote 标注 spotDate", html.includes("spotDate: d8"));

// ============ cacheOk 也按同样规则 ============
console.log("\n--- 缓存规则 ---");
ok("★ cacheOk 用 closedYmd8（不再要求等于今天）",
   /if\(d8\) return d8 >= closedYmd8;/.test(html));
ok("★ closedYmd8 来自 lastClosedTradingYmdDash",
   /const closedYmd8 = lastClosedTradingYmdDash\(\)/.test(html));

console.log(`\n${bad ? `${bad} 项不符合预期（通过 ${pass}）` : `全部通过（${pass} 项）`}`);
process.exit(bad ? 1 : 0);
