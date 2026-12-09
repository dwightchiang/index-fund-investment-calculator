const { MARKET_SRC, CLOSED_SRC } = require("./_deps.js");
// 中证系（93xxxx/Hxxxxx）涨跌的两条通道
//   A. Actions 预写 data/spot.json，页面读文件
//   B. Worker 加 csindex()，服务端绕过 CORS
const fs = require("fs");

let bad = 0, pass = 0;
const ok = (n, c, e) => { c ? pass++ : bad++;
  console.log(`${c ? "✓" : "✗"} ${n}` + (c || !e ? "" : `\n    ${e}`)); };
const eq = (n, g, w) => { const s = JSON.stringify(g) === JSON.stringify(w);
  s ? pass++ : bad++;
  console.log(`${s ? "✓" : "✗"} ${n}` + (s ? "" : `\n    got=${JSON.stringify(g)}\n    want=${JSON.stringify(w)}`)); };

// ============ A. spot.json 通道 ============
console.log("--- A. Actions 预写 spot.json ---");
const py = fs.readFileSync("tools/fetch_spot.py", "utf8");
ok("★ 脚本存在且用中证官网", py.includes("csindex-home/perf/index-perf"));
ok("★ 带正确 Referer（否则 403）", py.includes('"Referer": "https://www.csindex.com.cn/"'));
ok("★ 过滤 19900101 占位行", py.includes('"19900101"'));
ok("★ 读用户清单（新加的指数也能覆盖）", py.includes("user-state.json"));
ok("★ 只收中证官网能查的（93/95/6位/H）",
   py.includes("CSINDEX_RE") && py.includes("^(93|95)"));
ok("★ 全失败不写文件（保留旧数据）", py.includes("放弃写入（保留旧文件）"));

ok("★ 有 workflow", fs.existsSync(".github/workflows/update-spot.yml"));
const wf = fs.readFileSync(".github/workflows/update-spot.yml", "utf8");
ok("★ 每 10 分钟一次（*/10）", /cron: "\*\/10 1-7 \* \* 1-5"/.test(wf));
ok("★ 收盘后再补一次（15:10 北京 = 07:10 UTC）", /cron: "10 7 \* \* 1-5"/.test(wf));
ok("★ 注释说明为什么用 10 分钟（Worker 已实时，spot 只兜底）",
   wf.includes("Worker") && wf.includes("兜底"));
ok("★ 有 push 重试（盘中频繁提交会撞车）", wf.includes("git push && break"));

// 数据文件
console.log("\n--- A. 生成的数据 ---");
ok("★ data/spot.json 已生成", fs.existsSync("data/spot.json"));
if (fs.existsSync("data/spot.json")) {
  const spot = JSON.parse(fs.readFileSync("data/spot.json", "utf8"));
  const items = spot.items || {};
  const n = Object.keys(items).length;
  console.log(`  ${n} 个指数，generated_at=${spot.generated_at}`);
  ok("★ 有 93xxxx 系列", Object.keys(items).some((c) => /^93/.test(c)));
  ok("★ 有 Hxxxxx 系列", Object.keys(items).some((c) => /^H\d{5}$/.test(c)));
  // 逐个校验字段完整
  let broken = [];
  for (const [c, v] of Object.entries(items)) {
    if (typeof v.pct !== "number" || !isFinite(v.pct)) broken.push(c + ":pct");
    if (!(typeof v.close === "number" && v.close > 0)) broken.push(c + ":close");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(v.date || "")) broken.push(c + ":date");
  }
  ok("★ 所有条目字段完整（pct/close/date）", broken.length === 0, broken.slice(0, 5).join(", "));
  // 抽验已知值
  const c931139 = items["931139"];
  if (c931139) {
    eq("  931139 CS消费50 名称", c931139.name, "CS消费50");
    ok("  931139 pct 合理（-20~20）", Math.abs(c931139.pct) < 20, String(c931139.pct));
  }
  const h11136 = items["H11136"];
  if (h11136) eq("  H11136 中国互联网 名称", h11136.name, "中国互联网");
}

// 页面接入
console.log("\n--- A. 页面读 spot ---");
const html = fs.readFileSync("index.html", "utf8");
ok("★ 有 loadSpot", html.includes("async function loadSpot"));
ok("★ 有 spotQuote 兜底", html.includes("function spotQuote"));
ok("★ 启动时加载", /loadSpot\(\)\.then/.test(html));
ok("★ 每 10 分钟重读（对齐 Actions 的 */10）", /10\*60\*1000/.test(html));
// ★ 严格模式后：spot 排在实时源**之后**，只做最后兜底
ok("★ spot 排在实时源之后（不抢直连/代理的活）",
   html.indexOf("const sp = spotQuote(key);") > html.indexOf("// 2) 自建代理"));
ok("★ prev 反推保证 (price/prev-1) 一致",
   html.includes("const prev = price / (1 + it.pct/100)"));

// ★ 覆盖规则：Worker 的实时价不能被 spot 覆盖
ok("★ 定时器只在「无行情/错误/本就是预写值」时写入",
   html.includes("const isSpot = cur && cur.spot;")
   && html.includes("if(!cur || cur.err || isSpot){"));
ok("★ 启动时也不动已有真行情",
   html.includes("if(quotes[it.code] && !quotes[it.code].err) return;"));
ok("★ 预写值内部防回退（日期不能变旧）",
   /if\(isSpot && cur\.date && sp\.date && sp\.date < cur\.date\) return;/.test(html));

// 行为验证
const spotSrc = html.slice(html.indexOf("function spotQuote"),
                            html.indexOf("async function loadPercentiles"));

function lastClosedTradingYmdDash(now){
  const d = new Date(now || Date.now());
  const hm = d.getHours()*100 + d.getMinutes();
  const isWeekday = d.getDay()>=1 && d.getDay()<=5;
  const iso = x => `${x.getFullYear()}-${String(x.getMonth()+1).padStart(2,"0")}-${String(x.getDate()).padStart(2,"0")}`;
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

const mkSpot = (SPOT) => new Function("SPOT", MARKET_SRC + CLOSED_SRC + "\nfunction lastClosedTradingYmdDash(now){\n  const d = new Date(now || Date.now());\n  const hm = d.getHours()*100 + d.getMinutes();\n  const isWeekday = d.getDay()>=1 && d.getDay()<=5;\n  const iso = x => x.getFullYear()+\"-\"+String(x.getMonth()+1).padStart(2,\"0\")+\"-\"+String(x.getDate()).padStart(2,\"0\");\n  if(isWeekday && hm >= 1610) return iso(d);\n  d.setDate(d.getDate()-1);\n  while(d.getDay()===0 || d.getDay()===6) d.setDate(d.getDate()-1);\n  return iso(d);\n}\nfunction tradingNow(){\n  const d = new Date();\n  if(d.getDay()===0 || d.getDay()===6) return false;\n  const m = d.getHours()*60 + d.getMinutes();\n  return (m >= 570 && m <= 690) || (m >= 780 && m <= 900);\n}\n" + spotSrc + "\nreturn spotQuote;")(SPOT);
// ★ 用「最近已收盘交易日」而不是「今天」：
//   凌晨跑测试时今天是 12-09，但 spot 数据是 12-08 的收盘值，
//   新规则接受它。写死"今天"会在跨零点时误判。
/* ★ 期望日期按「今天是否开过盘」算，与 index.html 的 marketOpenedToday 一致：
     工作日 09:30 之后（含午休、收盘后）→ 用今天
     否则（凌晨/周末）                  → 最近已收盘交易日
   注意：这里必须和页面同源，否则测试会在午休时段误判。 */
const closedStr = (() => {
  const now = new Date();
  const hm = now.getHours() * 60 + now.getMinutes();
  const wd = now.getDay();
  const p = (x) => String(x).padStart(2, "0");
  const iso = (d) => `${d.getFullYear()}-${p(d.getMonth()+1)}-${p(d.getDate())}`;
  // 工作日 09:30 之后 → 今天开过盘
  if (wd >= 1 && wd <= 5 && hm >= 570) return iso(now);
  const d = new Date(now);
  d.setDate(d.getDate() - 1);
  while (d.getDay() === 0 || d.getDay() === 6) d.setDate(d.getDate() - 1);
  return iso(d);
})();
const SPOT_STUB = { items: {
  "931139": { name:"CS消费50", date: closedStr, close:15573.8, pct:2.49, src:"腾讯批量" },
  "H11136": { name:"中国互联网", date: closedStr, close:3156.96, pct:1.55, src:"中证官网" },
  "000905": { name:"中证500", date: closedStr, close:6354.94, pct:-0.94, src:"腾讯批量" },
} };
const spotQuote = mkSpot(SPOT_STUB);
const q = spotQuote("931139");
ok("★ spotQuote 返回完整报价", q && q.price > 0 && q.pct === 2.49, JSON.stringify(q));
eq("  date 是 8 位的收盘日", q.date, closedStr.replace(/-/g, ""));
ok("  src 保留真实来源", q.src === "腾讯批量·预写", q.src);
ok("  src 保留 spot.json 里的真实来源（腾讯批量/中证官网）",
   q.src === "腾讯批量·预写" || q.src === "中证官网·预写", q.src);
ok("★ 严格模式：不再输出 staleDay 字段（非当天直接返回 null）",
   q.staleDay === undefined, String(q.staleDay));
// (price/prev-1) 必须算回原 pct
const back = (q.price / q.prev - 1) * 100;
ok("★ (price/prev-1) 算回来等于原 pct", Math.abs(back - 2.49) < 0.001, back.toFixed(4));
// 负涨跌也要对
const q2 = spotQuote("000905");
const back2 = (q2.price / q2.prev - 1) * 100;
ok("★ 负涨跌也自洽", Math.abs(back2 - (-0.94)) < 0.001, back2.toFixed(4));
ok("不存在的代码返回 null", spotQuote("999999") === null);

// ============ B. Worker 通道 ============
console.log("\n--- B. Worker 走东财 stock/get（csindex 已删）---");
const wkj = fs.readFileSync("tools/worker.js", "utf8");
ok("★ worker.js 有 emSingle", wkj.includes("async function emSingle"));
ok("★ 用 stock/get 端点（不是 ulist）", wkj.includes("api/qt/stock/get"));
ok("★ 中证/华证优先走 emSingle",
   /if \(csi \|\| huazheng\) \{\s*tries\.push\(\(\) => emSingle\("2\." ?\+ ?c\)\);/.test(wkj));
ok("★ csindex 已彻底删除（防再被当成当日数据）",
   !/async function csindex/.test(wkj));
ok("★ 注释写明不要加回来", wkj.includes("csindex() 已删除，不要再加回来"));
ok("★ 仍保留东财 ulist/雪球 兜底",
   wkj.indexOf('emSingle("2." + c)') < wkj.indexOf('em("2." + c)'));
ok("★ 反推 prev（保持外部口径一致）", wkj.includes("price / (1 + pct / 100)"));

console.log(`\n${bad ? `${bad} 项不符合预期（通过 ${pass}）` : `全部通过（${pass} 项）`}`);
process.exit(bad ? 1 : 0);
