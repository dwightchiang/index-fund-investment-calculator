// 蛋卷（雪球）估值源接入：PE/PB 日更 + baifenwei 补 PS
const fs = require("fs");
const path = require("path");

let bad = 0, pass = 0;
const ok = (n, c, e) => { c ? pass++ : bad++;
  console.log(`${c ? "✓" : "✗"} ${n}` + (c || !e ? "" : `\n    ${e}`)); };
const eq = (n, g, w) => { const s = JSON.stringify(g) === JSON.stringify(w);
  s ? pass++ : bad++;
  console.log(`${s ? "✓" : "✗"} ${n}` + (s ? "" : `\n    got=${JSON.stringify(g)}\n    want=${JSON.stringify(w)}`)); };

const py = fs.readFileSync("tools/fetch_baifenwei.py", "utf8");
const jf = JSON.parse(fs.readFileSync("data/baifenwei.json", "utf8"));
const it = (jf.items || {}).HSTECH || {};

// ============ ① 脚本里有两个源 ============
console.log("--- ① 双源接入 ---");
ok("★ 有 DANJUAN_TARGETS 配置", py.includes("DANJUAN_TARGETS"));
ok("★ HSTECH → HKHSTECH 映射", /"HSTECH":\s*"HKHSTECH"/.test(py));
ok("★ 有 fetch_danjuan 函数", py.includes("def fetch_danjuan("));
ok("★ 调蛋卷的 detail 接口",
   py.includes("danjuanfunds.com/djapi/index_eva/detail/"));
ok("★ 带 Referer（蛋卷要求）", /"Referer":\s*"https:\/\/danjuanfunds.com\//.test(py));
ok("★ 有小数→百分数转换", py.includes("def pct100(") || py.includes("pct100"));

// ============ ② 小数转换逻辑 ============
console.log("\n--- ② 分位换算（蛋卷给 0.0239 = 2.39%）---");
function pct100(v) {
  if (v === null || v === undefined) return null;
  const f = Number(v);
  if (!isFinite(f)) return null;
  return Math.abs(f) <= 1.5 ? Math.round(f * 100 * 100) / 100 : Math.round(f * 100) / 100;
}
eq("★ 0.0239 → 2.39", pct100(0.0239), 2.39);
eq("★ 0.0246 → 2.46", pct100(0.0246), 2.46);
eq("★ 0.5 → 50（边界，仍当小数）", pct100(0.5), 50);
eq("★ 已经是百分数 12.5 → 12.5（不重复乘）", pct100(12.5), 12.5);
eq("null → null", pct100(null), null);

// ============ ③ 合并结果（实际数据文件） ============
console.log("\n--- ③ data/baifenwei.json 实际内容 ---");
console.log(`  date=${it.date} date_from=${it.date_from} pe=${it.pe} pb=${it.pb}`);
console.log(`  pe_pct=${it.pe_pct} pb_pct=${it.pb_pct} ps_pct=${it.ps_pct} min=${it.min_pct}`);

ok("★ 数据日期是 12-09（蛋卷日更，不是 baifenwei 的 12-08）",
   String(it.date) === "2026-12-09", String(it.date));
eq("★ date_from 标明来自蛋卷", it.date_from, "danjuan");
ok("★ PE 分位来自蛋卷（2.39）", Math.abs(it.pe_pct - 2.39) < 0.01, String(it.pe_pct));
ok("★ PB 分位来自蛋卷（2.46）", Math.abs(it.pb_pct - 2.46) < 0.01, String(it.pb_pct));
ok("★ PS 分位仍来自 baifenwei（1.3，蛋卷没有 PS）",
   Math.abs(it.ps_pct - 1.3) < 0.01, String(it.ps_pct));
ok("★ ★ min_pct 只用蛋卷 PE/PB，取较小 = 2.39（不再含 PS 的 1.3）",
   Math.abs(it.min_pct - 2.39) < 0.01, String(it.min_pct));
eq("★ min_which 标明是 PE（PE 2.39 < PB 2.46）", it.min_which, "PE");
eq("★ pcts 里只有 PE/PB 两项（不含 PS）", Object.keys(it.pcts || {}).sort(), ["PB","PE"]);
ok("★ PE/PB 绝对值来自蛋卷", Math.abs(it.pe - 17.0012) < 0.01 || Math.abs(it.pe - 17.02) < 0.1,
   String(it.pe));

// ============ ④ 优先级：蛋卷不许被 baifenwei 覆盖 ============
console.log("\n--- ④ 覆盖顺序 ---");
ok("★ 有 dj_owned 保护机制", py.includes("dj_owned"));
ok("★ 蛋卷的 date 不会被 hist 覆盖",
   /if "date" not in dj_owned/.test(py));
ok("★ 蛋卷的 pe_pct/pb_pct 不会被覆盖",
   /k not in dj_owned/.test(py));
ok("★ 注释写明「日更优先」", py.includes("日更数据优先") || py.includes("日更") );

// ============ ⑤ 页面侧：10 天容忍仍然有效 ============
console.log("\n--- ⑤ 页面侧 ---");
const html = fs.readFileSync("index.html", "utf8");
ok("★ bfwFresh 容忍 10 天（周更/日更都能用）",
   /return ageDays <= 10;/.test(html));
ok("★ 不再要求「必须是最近已收盘交易日」",
   !/return norm\(item\.date\) >= lastClosedTradingYmdDash\(now\);/.test(html));

// ============ ⑥ workflow 注释更新 ============
console.log("\n--- ⑥ workflow ---");
const wf = fs.readFileSync(path.join(".github", "workflows", "update-baifenwei.yml"), "utf8");
ok("★ 注释写明两个源", wf.includes("蛋卷") && wf.includes("baifenwei"));
ok("★ 注释写明日更/周更", wf.includes("日更") && wf.includes("周更"));
ok("★ 保留三个定时", (wf.match(/- cron:/g) || []).length === 3);

console.log(`\n${bad ? `${bad} 项不符合预期（通过 ${pass}）` : `全部通过（${pass} 项）`}`);
process.exit(bad ? 1 : 0);
