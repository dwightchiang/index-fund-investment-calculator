// 每个交易日 11:40 自动导入估值历史「最低分位」CSV（2026-12-26）
//
// 用户场景：D:\coding\index-percentage\data\valuation_history_<当天>.csv
//   由本地计划任务在交易日 11:40 跑 tools/import_valuation_csv.py，
//   转存成 data/valuation-import.json；页面每分钟轮询并自动应用到清单。
//
// 覆盖：
//   ① Python 脚本：表头校验 / 行数统计 / 转存 / 交易日门禁 / 缺文件 / GBK 重定向
//   ② 页面：数据文件、轮询、交易日判断、只导一次、复用 applyPctCsv
//   ③ 计划任务与启动脚本接线
//
// 注意：本沙箱禁止 Node 用管道 spawn Python（spawnSync EPERM，已有的
// test_gbk_console.js 同样如此）。这里让 Python 把结果写文件、用 stdio:"ignore"
// 起子进程再读文件，避免捕获输出，两种环境都能跑。
const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");

const html = fs.readFileSync("index.html", "utf8");
const script = fs.readFileSync("tools/import_valuation_csv.py", "utf8");
const ps1 = fs.readFileSync("register_tasks.ps1", "utf8");
const bat = fs.readFileSync("run_1140.bat", "utf8");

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

// ============ ① Python 脚本（静态接线） ============
console.log("--- ① Python 脚本（静态） ---");
ok("★ 有 tools/import_valuation_csv.py", fs.existsSync("tools/import_valuation_csv.py"));
ok("★ 文件名模板 valuation_history_<date>.csv", script.includes('FILE_TEMPLATE = "valuation_history_{date}.csv"'));
ok("★ 默认目录 D:\\coding\\index-percentage\\data", script.includes(String.raw`DEFAULT_DIR = r"D:\coding\index-percentage\data"`));
ok("★ 输出 data/valuation-import.json", script.includes("valuation-import.json"));
ok("★ 复用 dca 的交易日判断", script.includes("from dca.sources.eastmoney import is_trade_date"));
ok("★ 有 --date / --force 参数", script.includes("--date") && script.includes("--force"));
ok("★ 原样转存 CSV（供页面 parsePctCsv）", /"csv": text/.test(script));
ok("★ 原子写入（先 tmp 再替换）", /os\.replace\(tmp, path\)/.test(script));
ok("★ ★ 启动时 reconfigure stdout（GBK 重定向回归）",
   /reconfigure\(encoding="utf-8", errors="replace"\)/.test(script));

// ============ ② 页面接线 ============
console.log("\n--- ② 页面接线 ---");
ok("★ 有提示条 id=vinHint", html.includes('id="vinHint"'));
ok("★ 提示文案写明目录与文件名", html.includes("valuation_history_&lt;当天日期&gt;.csv"));
ok("★ 数据文件 data/valuation-import.json", html.includes('const VIN_FILE = "data/valuation-import.json"'));
ok("★ 已导入日期 key", html.includes('const VIN_KEY  = "dca-vin-imported"'));
ok("★ 有 loadValuationImport", html.includes("async function loadValuationImport"));
ok("★ 有 autoImportValuationPct", html.includes("async function autoImportValuationPct"));
ok("★ 每分钟轮询", /setInterval\(\(\)=>\{ autoImportValuationPct\(\); \}, 60\*1000\)/.test(html));
ok("★ 打开 8 秒先查一次", /setTimeout\(\(\)=>\{ autoImportValuationPct\(\); \}, 8000\)/.test(html));
ok("★ 复用 parsePctCsv", /parsePctCsv\(j\.csv/.test(html));
ok("★ 复用 applyPctCsv", /applyPctCsv\(rows\)/.test(html));
ok("★ 同一天只导一次（记日期）", html.includes("vinMarkImported(ymd)"));
ok("★ 有 vinIsTradingDay 判断", html.includes("function vinIsTradingDay"));

// 实际跑 vinIsTradingDay（复用 MKT_HOLIDAYS + mktSessionsOf）
const SRC = slice("const MKT_HOLIDAYS", "/* 某市场某天的有效交易时段")
  + slice("function mktSessionsOf", "定投窗口的两种判定模式")
  + slice("/* 今天（北京时间）是不是 A 股交易日", "function vinImportedDate");
const M = new Function(SRC + "\nreturn { vinIsTradingDay };")();

function at(y, m, d){ return new Date(y, m - 1, d, 11, 40); }
eq("★ 周六（2026-12-26）不是交易日", M.vinIsTradingDay(at(2026, 12, 26)), false);
eq("★ 周五（2026-12-25，未登记）是交易日", M.vinIsTradingDay(at(2026, 12, 25)), true);
eq("★ 元旦登记 A:[] → 非交易日", M.vinIsTradingDay(at(2027, 1, 1)), false);
eq("★ 周日不是交易日", M.vinIsTradingDay(at(2026, 12, 27)), false);
eq("★ 2027-01-04（周一，未登记）是交易日", M.vinIsTradingDay(at(2027, 1, 4)), true);

// ============ ③ 计划任务 / 脚本接线 ============
console.log("\n--- ③ 计划任务与脚本 ---");
ok("★ 计划任务名 IndexDCA-ImportPct-1140", ps1.includes("IndexDCA-ImportPct-1140"));
ok("★ 计划任务时刻 11:40", ps1.includes('-At "11:40"'));
ok("★ 计划任务指向 run_1140.bat", ps1.includes("$batImport") && ps1.includes('"run_1140.bat"'));
ok("★ 启动脚本存在", fs.existsSync("run_1140.bat"));
ok("★ 启动脚本跑 import_valuation_csv.py", bat.includes("import_valuation_csv.py"));
ok("★ 启动脚本写日志", bat.includes("valuation-import.log"));
ok("★ 注册脚本删除项同步更新", ps1.includes("'IndexDCA-ImportPct-1140'"));
ok("★ ★ register_tasks.ps1 能被 PowerShell 解析（BOM/编码）",
   /^﻿/.test(ps1) && ps1.includes("IndexDCA-ImportPct-1140"));

// ============ ④ Python 实际执行（环境允许时） ============
console.log("\n--- ④ Python 实际执行 ---");
const py = process.env.PYTHON || "python";
const driver = String.raw`
import importlib.util, io, json, pathlib, sys, datetime as dt

# ★ 2026-12-28：仓库路径末尾带 U+200C，计划任务 >> log 是 GBK 重定向。
# 先伪造一个 GBK 的 stdout，再 import 模块——模块启动时的 reconfigure 必须把它救回来，
# 否则 print 输出含 U+200C 的路径会 UnicodeEncodeError（本次真实踩到的坑）。
class FakeGbk(io.TextIOWrapper):
    def isatty(self):
        return True
_fake = io.BytesIO()
_fake_stream = FakeGbk(_fake, encoding="gbk")
sys.stdout = _fake_stream

spec = importlib.util.spec_from_file_location("vin", sys.argv[1])
m = importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)

GOOD = "timestamp,index_name,PE_value,PE_percentile,PB_value,PB_percentile,PS_value,PS_percentile,lowest_metric,lowest_percentile\n2026-12-25T09:05:04+08:00,中证环保,24.7,31.11,1.96,2.43,1.93,9.35,PB,2.43\n2026-12-25T09:05:48+08:00,工业有色,10.39,0.54,2.4,50.31,0.9,56.61,PE,0.54\n"
res = {}

res["v_ok"] = m.validate_header(GOOD)
res["v_no_name"] = m.validate_header("a,b,c\n1,2,3")
res["v_no_pct"] = m.validate_header("timestamp,index_name\n1,x")
res["v_empty"] = m.validate_header("")
res["count"] = m.count_rows(GOOD)

d = dt.date(2026, 12, 26)
ok_res, why = m.is_trade_date(d)
res["gate_sat"] = [ok_res, "周末" in why]

tmp = pathlib.Path(".tmp/vintest")
tmp.mkdir(parents=True, exist_ok=True)
f = tmp / "valuation_history_2026-12-25.csv"
f.write_text(GOOD, encoding="utf-8")
payload = m.build_payload(dt.date(2026, 12, 25), tmp)
res["payload_date"] = payload["date"]
res["payload_file"] = payload["file"]
res["payload_rows"] = payload["rows"]
res["payload_has_csv"] = bool(payload.get("csv"))

out = tmp / "valuation-import.json"
m.write_json_atomic(out, payload)
res["written"] = out.exists()
res["written_json"] = json.loads(out.read_text(encoding="utf-8"))["date"]

try:
    m.build_payload(dt.date(2027, 1, 1), tmp)
    res["missing_raised"] = False
except FileNotFoundError:
    res["missing_raised"] = True

m.is_trade_date = lambda day: (False, "测试-非交易日")
sys.argv = ["vin", "--date", "2026-12-25", "--dir", str(tmp), "--out", str(tmp / "skip.json")]
res["skip_code"] = m.main()
res["skip_nofile"] = not (tmp / "skip.json").exists()

m.is_trade_date = lambda day: (True, "测试-交易日")
sys.argv = ["vin", "--date", "2026-12-25", "--dir", str(tmp), "--out", str(tmp / "ok.json")]
res["ok_code"] = m.main()
res["ok_file"] = (tmp / "ok.json").exists()

sys.argv = ["vin", "--date", "2027-01-01", "--dir", str(tmp), "--out", str(tmp / "no.json"), "--force"]
res["no_file_code"] = m.main()

# ★ GBK 回归：输出路径带 U+200C，在 GBK stdout 下必须退出 0、写出文件、日志不崩
zw = chr(0x200c)
out_zw = str(tmp / ("out" + zw + ".json"))
sys.argv = ["vin", "--date", "2026-12-25", "--dir", str(tmp), "--out", out_zw]
res["gbk_code"] = m.main()
res["gbk_wrote"] = pathlib.Path(out_zw).exists()
try:
    _fake_stream.flush()
except Exception:
    pass
res["gbk_text"] = _fake.getvalue().decode("utf-8", "replace")
res["gbk_has_zw"] = zw in res["gbk_text"]
res["gbk_has_ok"] = "[OK]" in res["gbk_text"]

pathlib.Path(".tmp/vintest/result.json").write_text(json.dumps(res), encoding="utf-8")
`;

const r = spawnSync(py, ["-c", driver, "tools/import_valuation_csv.py"],
                    { stdio: "ignore", encoding: "utf8" });
let out = null;
if (r.error) {
  console.log(`✗ 跑不起 Python（${py}）：${r.error.message}`);
  bad++;
} else if (r.status !== 0) {
  console.log(`✗ Python 驱动退出码 ${r.status}`);
  bad++;
} else {
  try {
    out = JSON.parse(fs.readFileSync(".tmp/vintest/result.json", "utf8"));
  } catch (e) { console.log(`✗ 解析结果文件失败：${e.message}`); bad++; }
}
if (out) {
  eq("★ 合法表头校验通过", out.v_ok, [true, "ok"]);
  eq("★ 缺 index_name 被拒", out.v_no_name[0], false);
  ok("★ 缺 lowest_percentile 被拒", out.v_no_pct[0] === false, JSON.stringify(out.v_no_pct));
  eq("★ 空 CSV 被拒", out.v_empty[0], false);
  eq("★ 数出 2 行有效数据", out.count, 2);
  eq("★ 周六被交易日门禁拦下", out.gate_sat, [false, true]);
  eq("★ payload 日期正确", out.payload_date, "2026-12-25");
  eq("★ payload 文件名正确", out.payload_file, "valuation_history_2026-12-25.csv");
  eq("★ payload 行数正确", out.payload_rows, 2);
  eq("★ payload 带原始 CSV", out.payload_has_csv, true);
  eq("★ 原子写入成功", out.written, true);
  eq("★ 写入内容日期正确", out.written_json, "2026-12-25");
  eq("★ 缺文件抛 FileNotFoundError", out.missing_raised, true);
  eq("★ 非交易日返回 0", out.skip_code, 0);
  eq("★ 非交易日不写文件", out.skip_nofile, true);
  eq("★ 交易日返回 0", out.ok_code, 0);
  eq("★ 交易日写文件", out.ok_file, true);
  eq("★ 缺文件（--force）返回 1", out.no_file_code, 1);
  eq("★ ★ GBK 重定向 + U+200C 路径：退出 0", out.gbk_code, 0);
  eq("★ ★ GBK 重定向：仍写出文件", out.gbk_wrote, true);
  eq("★ ★ GBK 重定向：日志含 U+200C", out.gbk_has_zw, true);
  ok("★ ★ GBK 重定向：日志有 [OK]", out.gbk_has_ok, JSON.stringify(out.gbk_text));
}

console.log(`\n${bad ? `${bad} 项不符合预期（通过 ${pass}）` : `全部通过（${pass} 项）`}`);
process.exit(bad ? 1 : 0);
