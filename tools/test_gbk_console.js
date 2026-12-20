// 雪球抓取脚本必须能在 GBK 控制台下跑完（2026-12-19 修的坑）
//
// 事故：Actions 跑在 Linux（UTF-8），所以 print("✓ ...") 一直没问题；
//   本地 Windows 控制台是 cp936（GBK），没有 ✓ / ✗ 这两个字符 ——
//   UnicodeEncodeError 崩在最后一行，数据明明已经拉到了，却报错退出。
//
// 这里用 Python 冒充一个「编码 = gbk 的真控制台」（isatty 为真），
// 把 main() 的两条路径（成功 / 全部失败）都跑一遍：
//   · gbk 下标记退化成 [OK] / [FAIL]，不抛异常
//   · utf-8 下仍然是 ✓ / ✗（Actions 的输出不许变）
const { spawnSync } = require("child_process");
const path = require("path");

let bad = 0, pass = 0;
const ok = (n, c, e) => { c ? pass++ : bad++;
  console.log(`${c ? "✓" : "✗"} ${n}` + (c || !e ? "" : `\n    ${e}`)); };
const eq = (n, g, w) => { const s = JSON.stringify(g) === JSON.stringify(w);
  s ? pass++ : bad++;
  console.log(`${s ? "✓" : "✗"} ${n}` + (s ? "" : `\n    got=${JSON.stringify(g)}\n    want=${JSON.stringify(w)}`)); };

const py = process.env.PYTHON || "python";
const script = path.resolve("tools/fetch_danjuan_ndx.py");

const driver = String.raw`
import importlib.util, io, json, pathlib, sys, tempfile

spec = importlib.util.spec_from_file_location("fd", sys.argv[1])
m = importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)

class FakeTty(io.TextIOWrapper):
    """冒充控制台：isatty() 为真，编码由参数指定（cp936 = 用户那台机器）"""
    def isatty(self):
        return True

real_out = sys.stdout
res = {}

def probe_marks(enc):
    buf = io.BytesIO()
    sys.stdout = FakeTty(buf, encoding=enc)
    try:
        return list(m._marks())
    finally:
        sys.stdout = real_out

def no_network(*a, **k):
    raise RuntimeError("离线用例：不真的发请求")

def run_tty(enc):
    buf = io.BytesIO()
    sys.stdout = FakeTty(buf, encoding=enc)
    try:
        code = m.main()
        sys.stdout.flush()
        return {"code": code, "text": buf.getvalue().decode(enc, "strict")}
    finally:
        sys.stdout = real_out

res["marks_utf8"] = probe_marks("utf-8")
res["marks_gbk"] = probe_marks("gbk")

# ① 全部失败：以前就是在这条 print 上崩的
m.fetch = no_network
res["fail"] = run_tty("gbk")

# ② 成功：能算出结果、能写文件、能打印
tmp = pathlib.Path(tempfile.mkdtemp()) / "danjuan.json"
m.OUT = tmp
m.build_item = lambda code: {
    "name": "纳指100", "code": "NDX", "src": "x", "source": "danjuan",
    "pe": 25.0, "pb": 8.0, "pe_pct": 12.0, "pb_pct": 50.0, "date": "2026-12-18",
}
res["ok"] = run_tty("gbk")
res["wrote"] = tmp.exists()

print(json.dumps(res))
`;

console.log("--- ① Python 驱动：假 GBK 控制台跑 main() ---");
const r = spawnSync(py, ["-c", driver, script], { encoding: "utf8" });
if (r.error) {
  console.log(`✗ 跑不起 Python（${py}）：${r.error.message}`);
  process.exit(1);
}
if (r.status !== 0) {
  console.log("✗ Python 退出码非 0（这就是那个 UnicodeEncodeError 回归）");
  console.log((r.stderr || "").split("\n").slice(-12).join("\n"));
  process.exit(1);
}

let out = {};
try { out = JSON.parse(r.stdout.trim().split("\n").pop()); }
catch (e) { console.log(`✗ 解析驱动输出失败：${e.message}\n${r.stdout}`); process.exit(1); }

console.log("--- ② 标记按编码退化 ---");
eq("★ utf-8 控制台仍是 ✓ / ✗（Actions 的输出不变）", out.marks_utf8, ["✓", "✗"]);
eq("★ ★ gbk 控制台退化成 [OK] / [FAIL]", out.marks_gbk, ["[OK]", "[FAIL]"]);

console.log("\n--- ③ main() 在 GBK 控制台下不崩 ---");
eq("★ 全部失败时返回 1", out.fail && out.fail.code, 1);
ok("★ ★ 失败行能打出来（不再 UnicodeEncodeError）",
   !!(out.fail && out.fail.text.includes("[FAIL]")), JSON.stringify(out.fail));
ok("★ 仍写明「全部失败，不写文件」",
   !!(out.fail && out.fail.text.includes("全部失败")), JSON.stringify(out.fail));

console.log("\n--- ④ 成功路径 ---");
eq("★ 成功时返回 0", out.ok && out.ok.code, 0);
ok("★ ★ 成功行用的是 [OK]",
   !!(out.ok && out.ok.text.includes("[OK]")), JSON.stringify(out.ok));
ok("★ 真的写了文件", out.wrote === true, String(out.wrote));
ok("★ 汇总行还能读（含「已写入」）",
   !!(out.ok && out.ok.text.includes("已写入")), JSON.stringify(out.ok));

console.log(`\n${bad ? "✗" : "✓"} 共 ${pass + bad} 项，通过 ${pass}${bad ? `，不符合预期 ${bad}` : ""}`);
process.exit(bad ? 1 : 0);
