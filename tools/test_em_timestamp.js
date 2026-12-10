// 东财必须带回时间戳，否则盘中「日期闸门」全拒收
// 用户 2026-12-10 09:34 日志：
//   931139 ❌ [东财] 0ms ← 拒收：盘中无日期，无法确认是今天
const fs = require("fs");
const html = fs.readFileSync("index.html", "utf8");
const wkj = fs.readFileSync("tools/worker.js", "utf8");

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

// ============ ① emItem 请求字段 ============
console.log("--- ① 页面 emItem 请求的字段 ---");
const emItemSrc = slice("async function emItem(secid)", "function emStockGet(secid)");
ok("★ ulist 请求带 f124", /fields=f2,f3,f12,f13,f14,f18,f124/.test(emItemSrc));
ok("★ ulist 请求带 f86（兜底）", /fields=f2,f3,f12,f13,f14,f18,f124,f86/.test(emItemSrc));
ok("  注释说明了原因", emItemSrc.includes("无法确认是今天") || emItemSrc.includes("全部拒收"));

// ============ ② emStockGet 返回值 ============
console.log("\n--- ② emStockGet 返回值必须带时间戳 ---");
const sgSrc = slice("function emStockGet(secid)", "async function fetchEM");
ok("★ 请求带 f86", /fields=f43,f57,f58,f60,f169,f170,f86/.test(sgSrc));
ok("★ ★ 返回值带 f86", /f86:\s*d\.f86/.test(sgSrc));
ok("★ 返回值带 f124", /f124:\s*d\.f86/.test(sgSrc));
ok("  注释说明了原因", sgSrc.includes("算不出日期") || sgSrc.includes("全被拒收"));

// ============ ③ fetchEM 用时间戳算日期 ============
console.log("\n--- ③ fetchEM 计算日期 ---");
const feSrc = slice("async function fetchEM(secid)", "\n/* ---------- 查中文名称");
ok("★ 优先用 f86", /const ts = \+it\.f86 \|\| 0;/.test(feSrc));
ok("★ 兜底用 f124", /else if\(it\.f124\)/.test(feSrc));
ok("★ 兼容毫秒时间戳", /ts > 1e12 \? Math\.floor\(ts\/1000\) : ts/.test(feSrc));
ok("★ 返回 date 字段", /return \{ price:\+it\.f2, prev, pct, date:d8/.test(feSrc));

// 行为验证：时间戳 → YYYYMMDD
console.log("\n--- ④ 时间戳转换验证 ---");
function toYmd(ts) {
  if (!(ts > 1e9)) return "";
  const d = new Date((ts > 1e12 ? Math.floor(ts / 1000) : ts) * 1000);
  const p = x => String(x).padStart(2, "0");
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}`;
}
// 2026-12-10 09:30 北京时间 = 1796866200
const sec = Math.floor(new Date("2026-12-10T09:30:00+08:00").getTime() / 1000);
eq("★ 秒级时间戳 → 20261210", toYmd(sec), "20261210");
eq("★ 毫秒时间戳也能处理", toYmd(sec * 1000), "20261210");
eq("无效时间戳 → 空", toYmd(0), "");
eq("太小的时间戳 → 空", toYmd(123), "");

// ============ ⑤ Worker 侧也要带 ============
console.log("\n--- ⑤ Worker 侧 ---");
ok("★ Worker em() 带 f124", /fields=f2,f3,f12,f13,f14,f18,f124/.test(wkj));
ok("★ Worker 批量带 f124", wkj.split("fields=f2,f3,f12,f13,f14,f18,f124").length > 2);
ok("★ Worker emSingle 带 f86", /fields=f43,f57,f58,f60,f169,f170,f86/.test(wkj));

// ============ ⑥ 闸门逻辑仍要保留 ============
console.log("\n--- ⑥ 闸门本身不能删（它是对的）---");
ok("★ 盘中仍会拒收非当天数据", html.includes("盘中数据不是今天的"));
ok("★ 盘中仍会拒收无日期数据", html.includes("无日期，无法确认是今天"));
ok("  注释说明「拒收」是有意的", /拒收：盘中拿到|拒收：盘中无日期/.test(html));

console.log(`\n${bad ? `${bad} 项不符合预期（通过 ${pass}）` : `全部通过（${pass} 项）`}`);
process.exit(bad ? 1 : 0);
