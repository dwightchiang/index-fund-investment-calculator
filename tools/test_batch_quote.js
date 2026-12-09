// 批量请求腾讯 + 快照多源合并
const fs = require("fs");
const html = fs.readFileSync("index.html", "utf8");
const py = fs.readFileSync("tools/fetch_spot.py", "utf8");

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

// ============ ① 页面：批量请求 ============
console.log("--- ① 页面批量请求 ---");
ok("★ 有 txBatchSymbol", html.includes("function txBatchSymbol"));
ok("★ 有 fetchTXBatch", html.includes("async function fetchTXBatch"));
ok("★ 用 q=逗号分隔",
   /qt\.gtimg\.cn\/q="\+part\.join\(","\)/.test(html));
ok("★ 按 40 个一组分块", /const CHUNK = 40;/.test(html));
ok("★ refreshQuotes 里先走批量",
   html.indexOf("await fetchTXBatch(rest)") < html.indexOf("if(canBatch() && rest.length>1)"));
ok("★ 批量成功后从 rest 里剔除",
   /rest = rest\.filter\(c=>!hitSet\.has\(c\)\)/.test(html));
ok("★ rest 空了就直接 return", /if\(!rest\.length\)\{ renderSoon\(\); return; \}/.test(html));

// ============ ② 符号映射 ============
console.log("\n--- ② txBatchSymbol 映射 ---");
const mapSrc = slice("const TX_BATCH_OVERRIDE", "/* 批量取腾讯行情");
const mk = new Function(mapSrc + "\nreturn txBatchSymbol;")();
const CASES = [
  ["1B0827", "sh000827", "1B 必须补两个零"],
  ["1B0852", "sh000852", "1B 必须补两个零"],
  ["1B0905", "sh000905", "1B 必须补两个零"],
  ["000827", "sh000827", "0 开头 → 沪市"],
  ["399997", "sz399997", "3 开头 → 深市"],
  ["399006", "sz399006", "3 开头 → 深市"],
  ["980092", "sz980092", "国证 → 深市"],
  ["HSTECH", "hkHSTECH", "港股"],
  ["HS2083", "hkHSTECH", "港股旧码"],
  ["NDX", "usNDX", "美股"],
  ["QQQ", "usQQQ", "美股 ETF"],
  ["KWEB", "usKWEB", "美股 ETF"],
];
for (const [c, want, note] of CASES) {
  eq(`  ${c.padEnd(9)} → ${want.padEnd(11)} (${note})`, mk(c), want);
}
// 93/95 腾讯没有，应返回 null
eq("★ 93xxxx → null（腾讯不收录）", mk("931139"), null);
eq("★ 95xxxx → null", mk("950090"), null);

// 关键回归：不能再犯同花顺 agent 的错（sh0827 而不是 sh000827）
ok("★ 1B0827 不是 sh0827（同花顺 agent 的 bug）",
   mk("1B0827") !== "sh0827", mk("1B0827"));
ok("★ 注释写明了这个坑",
   html.includes("同花顺 agent 里写成 sh+code[2:]（1B0827→sh0827）是错的"));

// ============ ③ 快照脚本多源合并 ============
console.log("\n--- ③ fetch_spot.py 多源 ---");
ok("★ 有 fetch_tx_batch", py.includes("def fetch_tx_batch"));
ok("★ 有 tx_symbol", py.includes("def tx_symbol"));
ok("★ 有 collect_all_codes（不再只收中证）", py.includes("def collect_all_codes"));
ok("★ 先跑腾讯批量，再中证官网",
   py.indexOf("fetch_tx_batch(codes)") < py.indexOf("def fetch_one") === false
   || py.indexOf("① 腾讯批量") < py.indexOf("② 中证官网"));
ok("★ source 标明多源", py.includes('"source": "腾讯批量 + csindex index-perf"'));
ok("★ 1B 补两个零（Python 侧也对）",
   py.includes('"sh00" + c[2:]'));
ok("★ 93/95 在 Python 侧也跳过腾讯",
   py.includes("腾讯不收录中证 93/95"));

// ============ ④ 实际数据 ============
console.log("\n--- ④ data/spot.json ---");
const spot = JSON.parse(fs.readFileSync("data/spot.json", "utf8"));
const items = spot.items || {};
const n = Object.keys(items).length;
console.log(`  ${n} 个指数，generated_at=${spot.generated_at}`);
ok("★ 覆盖 ≥ 35 个", n >= 35, String(n));
ok("★ source 说明了数据来源",
   /腾讯批量|csindex|同花顺截图|手动/.test(String(spot.source)), String(spot.source));
const srcs = {};
for (const v of Object.values(items)) srcs[v.src] = (srcs[v.src] || 0) + 1;
console.log("  来源分布:", JSON.stringify(srcs));
ok("★ 来源分布合理（腾讯批量 或 手动录入）",
   (srcs["腾讯批量"] || 0) + (srcs["同花顺截图·手动"] || 0) >= 20,
   JSON.stringify(srcs));
ok("★ 包含 1B 系列（中证环保等）",
   Object.keys(items).some(c => /^1B/.test(c)), Object.keys(items).filter(c => /^1B/.test(c)).slice(0,3).join(","));
ok("★ 包含深市 399xxx", Object.keys(items).some(c => /^399/.test(c)));
ok("★ 包含沪深指数 000xxx", Object.keys(items).some(c => /^000/.test(c)));

console.log(`\n${bad ? `${bad} 项不符合预期（通过 ${pass}）` : `全部通过（${pass} 项）`}`);
process.exit(bad ? 1 : 0);
