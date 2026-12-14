// 导入估值百分比 CSV
// 用户场景：自写程序跑估值 → CSV → 页面导入
// CSV 格式：timestamp,index_name,PE_value,PE_percentile,PB_value,PB_percentile,
//            PS_value,PS_percentile,lowest_metric,lowest_percentile
const fs = require("fs");
const path = require("path");
const html = fs.readFileSync("index.html", "utf8");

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
const SRC = slice("/* 解析一行 CSV", "if($(\"#btnPctCsv\"))");
const M = new Function(SRC + "\nreturn { parseCsvLine, guessCsvSep, parsePctCsv };")();

// ★ 用户提供的真实 CSV
const REAL = `timestamp,index_name,PE_value,PE_percentile,PB_value,PB_percentile,PS_value,PS_percentile,lowest_metric,lowest_percentile
2026-12-13 13:20:08,沪深300,,65.1,,22.58,,70.87,PB,22.58
2026-12-13T21:51:25+08:00,沪深300,13.39,65.1,1.33,22.58,1.42,70.87,PB,22.58
2026-12-14T10:28:39+08:00,工业有色,10.77,2.06,2.33,47.49,0.88,52.97,PE,2.06
2026-12-14T10:47:56+08:00,工业有色,10.77,2.06,2.33,47.49,0.88,52.97,PE,2.06
2026-12-14T11:00:00+08:00,中证环保,12.5,3.2,1.1,8.9,,,PE,3.2
2026-12-14T11:00:00+08:00,CS稀金属,15.1,5.5,2.2,12.3,1.1,30.1,PS,5.5
2026-12-14T11:00:00+08:00,稀土产业,20.1,8.8,3.3,15.2,2.2,25.0,PE,8.8
2026-12-14T11:00:00+08:00,中证现金流,9.1,1.2,,,0.5,2.2,PE,1.2
2026-12-14T11:00:00+08:00,云计算,30.5,12.1,4.4,22.2,,,PE,12.1
2026-12-14T11:00:00+08:00,中证1000,18.2,6.6,2.1,9.9,,,PE,6.6
2026-12-14T11:00:00+08:00,CSV_WRITE_TEST,1,1,1,1,1,1,PE,1`;

// ============ ① CSV 解析 ============
console.log("--- ① 解析 ---");
const rows = M.parsePctCsv(REAL);
// REAL 里 11 条数据行，其中 CSV_WRITE_TEST 被跳过 → 剩 10 条
ok(`★ 解析出 10 条（跳过 CSV_WRITE_TEST）`, rows.length === 10, `实际 ${rows.length}`);

const byName = {};
rows.forEach(r => { byName[r.name] = r; });
eq("★ 工业有色 最低分位 2.06", byName["工业有色"] && byName["工业有色"].pct, 2.06);
eq("★ 工业有色 指标 PE", byName["工业有色"] && byName["工业有色"].metric, "PE");
eq("★ 沪深300 最低分位 22.58", byName["沪深300"] && byName["沪深300"].pct, 22.58);
eq("★ 沪深300 指标 PB", byName["沪深300"] && byName["沪深300"].metric, "PB");
eq("★ 中证现金流 PE 绝对值", byName["中证现金流"] && byName["中证现金流"].pe, 9.1);
ok("★ CSV_WRITE_TEST 被跳过", !byName["CSV_WRITE_TEST"]);

// ============ ② 同名多条取最新 ============
console.log("\n--- ② 同名取最新 ---");
{
  const 沪深300 = rows.filter(r => r.name === "沪深300");
  eq("★ 沪深300 有 2 条", 沪深300.length, 2);
  const latest = 沪深300.reduce((a, b) => (b.ts > a.ts ? b : a));
  eq("★ 取时间戳更新的那条", latest.ts > 沪深300[0].ts, true);
  ok("★ 时间戳被正确解析", 沪深300[0].ts > 0, String(沪深300[0].ts));
  // "2026-12-13 13:20:08"（空格）和 "2026-12-13T21:51:25+08:00"（ISO）都能解析
  ok("★ 两种时间格式都能解析",
     沪深300[0].ts > 0 && 沪深300[1].ts > 沪深300[0].ts,
     `${沪深300[0].ts} / ${沪深300[1].ts}`);
}

// ============ ③ 格式健壮性 ============
console.log("\n--- ③ 格式健壮性 ---");
eq("★ 带引号的字段", M.parseCsvLine('a,"b,c",d', ","), ["a", "b,c", "d"]);
eq("★ 转义的双引号", M.parseCsvLine('"say ""hi""",x', ","), ['say "hi"', "x"]);
eq("★ 分号分隔", M.guessCsvSep("a;b;c"), ";");
eq("★ 制表符分隔", M.guessCsvSep("a\tb\tc"), "\t");
eq("★ 逗号分隔", M.guessCsvSep("a,b,c"), ",");
{
  const r = M.parsePctCsv("﻿" + REAL);      // BOM
  ok("★ UTF-8 BOM 能处理", r.length === 10, String(r.length));
}
{
  const r = M.parsePctCsv(REAL.replace(/\n/g, "\r\n"));   // CRLF
  ok("★ CRLF 能处理", r.length === 10, String(r.length));
}
{
  // 没有 lowest_percentile 列 → 自己算三个分位的最小
  const csv2 = `index_name,PE_percentile,PB_percentile,PS_percentile
工业有色,10.0,20.0,30.0
中证白酒,50.0,5.0,80.0`;
  const r2 = M.parsePctCsv(csv2);
  eq("★ 缺 lowest_percentile 时自己算（工业有色取 10）", r2[0] && r2[0].pct, 10);
  eq("★ 指标判定为 PE", r2[0] && r2[0].metric, "PE");
  eq("★ 中证白酒取 PB 5.0", r2[1] && r2[1].pct, 5);
  eq("★ 中证白酒指标 PB", r2[1] && r2[1].metric, "PB");
}
{
  // 表头大小写/下划线不敏感
  const csv3 = "INDEX_NAME,Lowest_Metric,LOWEST_PERCENTILE\n中证白酒,PE,4.4";
  const r3 = M.parsePctCsv(csv3);
  eq("★ 表头不区分大小写/下划线", r3.length === 1 && r3[0].pct, 4.4);
}
{
  const r4 = M.parsePctCsv("随便什么,没有列\nfoo,bar");
  eq("★ 缺 index_name → 返回空", r4.length, 0);
}

// ============ ④ 页面接线 ============
console.log("\n--- ④ 页面接线 ---");
ok("★ 有「导入百分比CSV」按钮", html.includes('id="btnPctCsv"'));
ok("★ 有文件选择 input", html.includes('id="pctCsvFile"'));
ok("★ accept 含 .csv", html.includes('accept=".csv'));
ok("★ 有 parsePctCsv", html.includes("function parsePctCsv"));
ok("★ 有 applyPctCsv", html.includes("function applyPctCsv"));
ok("★ 写入 it.min", /it\.min=String\(r\.pct\)/.test(html));
ok("★ 记下指标来源 it.minMetric", html.includes("it.minMetric="));
ok("★ 记下来源 it.minFrom", html.includes('it.minFrom="csv"'));
ok("★ 按名称匹配清单", /\.find\(x=>String\(x\.name\|\|""\)\.trim\(\)===r\.name\)/.test(html));
ok("★ 同名多条取最新", /latest\.set\(r\.name,r\)/.test(html) && /r\.ts>prev\.ts/.test(html));
ok("★ 写入后 save+render", /save\(\); render\(\); scheduleCloudPush\(\);/.test(html));
ok("★ 显示未匹配的名称", html.includes("未在清单里找到"));
ok("★ 允许重复选同一文件", html.includes('pctCsvFile").value=""'));

console.log(`\n${bad ? `${bad} 项不符合预期（通过 ${pass}）` : `全部通过（${pass} 项）`}`);
process.exit(bad ? 1 : 0);
