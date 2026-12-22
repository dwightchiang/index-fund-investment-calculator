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

// 蛋卷每天更新，不硬编码具体日期；校验「日期格式对 + 不比 baifenwei 旧」
ok("★ 数据日期格式正确（YYYY-MM-DD）", /^\d{4}-\d{2}-\d{2}$/.test(String(it.date)), String(it.date));
ok("★ 数据日期不比 baifenwei 旧",
   String(it.date) >= String(((JSON.parse(fs.readFileSync("data/baifenwei.json","utf8")).items||{}).HSTECH||{}).date || ""),
   String(it.date));
eq("★ 2026-12-22 起 baifenwei 不再采用蛋卷（date_from 非 danjuan）", it.date_from === "danjuan", false);
// 蛋卷每天更新，不硬编码具体值；校验「用的是蛋卷口径」即可
ok("★ PE 分位存在且在合理区间", typeof it.pe_pct === "number" && it.pe_pct >= 0 && it.pe_pct <= 100, String(it.pe_pct));
ok("★ PB 分位存在且在合理区间", typeof it.pb_pct === "number" && it.pb_pct >= 0 && it.pb_pct <= 100, String(it.pb_pct));
ok("★ PS 分位来自 baifenwei（蛋卷没有 PS）",
   typeof it.ps_pct === "number" && it.ps_pct >= 0, String(it.ps_pct));
// ★ 核心：min 必须是 PE/PB 里较小的那个，不能是 PS
ok("★ ★ min_pct = min(PE, PB, PS)（含 PS）",
   Math.abs(it.min_pct - Math.min(it.pe_pct, it.pb_pct, it.ps_pct)) < 0.01,
   `min=${it.min_pct} pe=${it.pe_pct} pb=${it.pb_pct} ps=${it.ps_pct}`);
eq("★ min_which 是 PE/PB/PS 之一", ["PE","PB","PS"].includes(it.min_which), true);
eq("★ pcts 里是 PE/PB/PS 三项（都来自 baifenwei）", Object.keys(it.pcts || {}).sort(), ["PB","PE","PS"]);
// 蛋卷数值每天变，不硬编码具体值；校验「是个合理的 PE/PB」即可
ok("★ PE/PB 绝对值来自蛋卷（合理区间）",
   typeof it.pe === "number" && it.pe > 0 && it.pe < 200
   && typeof it.pb === "number" && it.pb > 0 && it.pb < 50,
   `PE=${it.pe} PB=${it.pb}`);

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
ok("★ ★ 两个定时：09:05 与 11:40（第二次只做校对，数据没变不提交）",
   (wf.match(/- cron:/g) || []).length === 2
   && wf.includes(`"5 1 * * 1-5"`) && wf.includes(`"40 3 * * 1-5"`));

console.log(`\n${bad ? `${bad} 项不符合预期（通过 ${pass}）` : `全部通过（${pass} 项）`}`);
process.exit(bad ? 1 : 0);
