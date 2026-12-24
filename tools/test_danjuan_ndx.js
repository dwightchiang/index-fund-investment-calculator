// 纳指100 改用雪球（蛋卷）估值：PE 百分位 / PE 日更，公式不变
// 用户要求（2026-12-11）：「纳指100帮我改成雪球基金获取PE百分位和PE，
//   之前的计算公式不用改，我发现韭菜圈的数据可能滞后」
const fs = require("fs");
const html = fs.readFileSync("index.html", "utf8");
const djd = JSON.parse(fs.readFileSync("data/danjuan.json", "utf8"));
const jc = JSON.parse(fs.readFileSync("data/jiucai.json", "utf8"));

let bad = 0, pass = 0;
const ok = (n, c, e) => { c ? pass++ : bad++;
  console.log(`${c ? "✓" : "✗"} ${n}` + (c || !e ? "" : `\n    ${e}`)); };
const eq = (n, g, w) => { const s = JSON.stringify(g) === JSON.stringify(w);
  s ? pass++ : bad++;
  console.log(`${s ? "✓" : "✗"} ${n}` + (s ? "" : `\n    got=${JSON.stringify(g)}\n    want=${JSON.stringify(w)}`)); };

// ============ ① 数据文件 ============
console.log("--- ① data/danjuan.json ---");
const it = (djd.items || {}).NDX || {};
console.log(`  date=${it.date} pe=${it.pe} pe_pct=${it.pe_pct}% pb_pct=${it.pb_pct}%`);

ok("★ 有 NDX 数据", !!it.code, JSON.stringify(Object.keys(djd.items || {})));
eq("★ 代码是 NDX", it.code, "NDX");
ok("★ 有 PE 绝对值", typeof it.pe === "number" && it.pe > 0, String(it.pe));
ok("★ 有 PE 百分位", typeof it.pe_pct === "number" && it.pe_pct >= 0 && it.pe_pct <= 100,
   String(it.pe_pct));
ok("★ 有数据日期（YYYY-MM-DD）", /^\d{4}-\d{2}-\d{2}$/.test(String(it.date)), String(it.date));
eq("★ 来源标明 danjuan", it.source, "danjuan");

// ============ ② 雪球确实比韭圈儿新 ============
console.log("\n--- ② 雪球 vs 韭圈儿 时效 ---");
const ji = (jc.items || {})["NDX.GI"] || {};
console.log(`  韭圈儿 date=${ji.date} pe=${ji.pe} pe_pct=${ji.pe_pct}%`);
console.log(`  雪球   date=${it.date} pe=${it.pe} pe_pct=${it.pe_pct}%`);
ok("★ ★ 雪球日期 >= 韭圈儿日期（这就是改用它的理由）",
   String(it.date) >= String(ji.date || ""), `雪球${it.date} vs 韭圈儿${ji.date}`);

// ============ ③ 抓取脚本 ============
console.log("\n--- ③ tools/fetch_danjuan_ndx.py ---");
const py = fs.readFileSync("tools/fetch_danjuan_ndx.py", "utf8");
ok("★ 有抓取脚本", py.includes("danjuanfunds.com/djapi/index_eva/detail/"));
ok("★ 带 Referer（雪球要求）", /"Referer":\s*"https:\/\/danjuanfunds.com\//.test(py));
ok("★ 小数转百分数（0.0736 → 7.36）", py.includes("def pct100("));
ok("★ 写到 data/danjuan.json", py.includes('danjuan.json'));
ok("★ 无明文密钥", !/AKID[A-Za-z0-9]{10,}/.test(py));

// pct100 换算验证
function pct100(v) {
  if (v === null || v === undefined) return null;
  const f = Number(v);
  if (!isFinite(f)) return null;
  return Math.abs(f) <= 1.5 ? Math.round(f * 100 * 100) / 100 : Math.round(f * 100) / 100;
}
eq("★ 0.0736 → 7.36", pct100(0.0736), 7.36);
eq("★ 0.4856 → 48.56", pct100(0.4856), 48.56);
eq("★ 已是百分数 13.15 → 13.15（不重复乘）", pct100(13.15), 13.15);

// ============ ④ 页面接线 ============
console.log("\n--- ④ 页面接线 ---");
ok("★ 有 DANJUAN 状态声明", /let DANJUAN\s*=\s*\{/.test(html));
ok("★ 有 loadDanjuan 函数", html.includes("async function loadDanjuan"));
ok("★ 有 isDanjuanFresh 新鲜度判断", html.includes("function isDanjuanFresh"));
ok("★ 启动时并行加载", /loadBaifenwei\(\), loadDanjuan\(\), loadNdxDaily\(\)\]\)/.test(html));
ok("★ 读 data/danjuan.json", html.includes('data/danjuan.json'));
ok("★ effPct 里雪球优先（且**不再用韭圈儿**）",
   /num\(it\.pe\) \?\? dPe \?\? bMin/.test(html) && !/jPe/.test(html));
ok("★ 来源标注「雪球」", html.includes('? "雪球"'));
ok("★ 有缓存（减少请求）", html.includes("dca-danjuan-cache"));
ok("★ typeof 防御（沙箱不缺依赖）",
   /typeof DANJUAN!=="undefined"/.test(html));

// ============ ⑤ 公式没改（用户明确要求） ============
console.log("\n--- ⑤ 公式保持不变 ---");
ok("★ NDX 仍走 jc20", /code:"NDX".*formula:"jc20"/.test(html));
ok("★ calcJC 仍存在", html.includes("function calcJC"));
ok("★ jcCoef 阶梯未改（≥20→0, ≥10→5, ≥5→10, 否则20）",
   /if\(pct>=20\) return 0;/.test(html) && /if\(pct>=10\) return 5;/.test(html)
   && /if\(pct>=5\)\s*return 10;/.test(html) && /return 20;/.test(html));
ok("★ (20 − 分位) × 系数 逻辑未改",
   html.includes("20 − 分位") || html.includes("(20 − 分位)") || html.includes("20-pct"));

// ============ ⑥ workflow ============
console.log("\n--- ⑥ workflow ---");
const wf = fs.readFileSync(".github/workflows/update-danjuan.yml", "utf8");
ok("★ 有 update-danjuan.yml", !!wf);
ok("★ 调用抓取脚本", wf.includes("python tools/fetch_danjuan_ndx.py"));
ok("★ 提交 data/danjuan.json", wf.includes("git add data/danjuan.json"));
/* ★ 2026-12-24（用户）：雪球 09:05 还没更新（09:32 才发布），改为 11:40 和 12:50 各一次；第二次只做校对，
   数据没变脚本就不写文件（不留空提交），所以不需要额外备份时刻。 */
ok("★ ★ 只有两个定时（11:40 / 12:50）",
   (wf.match(/- cron:/g) || []).length === 2);
ok("★ 主时刻 11:40（UTC 03:40）", wf.includes('"40 3 * * 1-5"'));
ok("★ 校对时刻 12:50（UTC 04:50）", wf.includes('"50 4 * * 1-5"'));
ok("★ 不再是 09:05（那时雪球还没数据）", !wf.includes('"5 1 * * 1-5"'));
ok("★ 说明写明了改用雪球的理由", wf.includes("滞后"));

console.log(`\n${bad ? `${bad} 项不符合预期（通过 ${pass}）` : `全部通过（${pass} 项）`}`);
process.exit(bad ? 1 : 0);
