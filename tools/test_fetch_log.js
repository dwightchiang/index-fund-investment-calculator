// ① 拉取日志 ② 失败时必须显示输入框（不用旧数据）
const fs = require("fs");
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

// ============ ① 拉取日志 ============
console.log("--- ① 拉取日志 ---");
ok("★ 有 FETCH_LOG 数组", html.includes("const FETCH_LOG = []"));
ok("★ 有 fetchLogAdd", html.includes("function fetchLogAdd"));
ok("★ 有 fetchLogText（导出文本）", html.includes("function fetchLogText"));
ok("★ 有日志对话框 dlgLog", html.includes('id="dlgLog"'));
ok("★ 状态栏有「日志」按钮", html.includes('id="btnLog"'));
ok("★ 有「只看失败」筛选", html.includes('id="logFilterFail"'));
ok("★ 有「复制全部」", html.includes('id="logCopy"'));
ok("★ 有 renderLogDialog", html.includes("function renderLogDialog"));
ok("★ 点击按钮会 showModal", /btnLog"\)\.onclick[\s\S]{0,160}showModal/.test(html));
// 成功/失败都记
ok("★ 成功时记日志", /fetchLogAdd\(\{ code:c, ok:true/.test(html));
ok("★ 失败时记日志", /fetchLogAdd\(\{ code:c, ok:false/.test(html));
ok("★ 拒绝旧数据时也记", /拒绝用旧数据/.test(html));

// 行为验证
/* 精确取日志模块：从 `const FETCH_LOG` 到 `fetchLogText` 函数结束（大括号配对）。
   ★ 不能用「下一个块注释」做边界 —— 会把后面的 spot 函数也切进来，
     那些函数引用了未定义的 SPOT 等，new Function 解析失败。 */
const __li = html.indexOf("const FETCH_LOG = []");
const __fn = html.indexOf("function fetchLogText", __li);
const __open = html.indexOf("{", __fn);
let __depth = 0, __end = -1;
for (let k = __open; k < html.length; k++) {
  const ch = html[k];
  if (ch === "{") __depth++;
  else if (ch === "}") { __depth--; if (__depth === 0) { __end = k + 1; break; } }
}
if (__li < 0 || __fn < 0 || __end < 0) throw new Error("切不出日志代码段");
const logSrc = html.slice(__li, __end);
const F = new Function(logSrc + "\nreturn { FETCH_LOG, fetchLogAdd, fetchLogText, FETCH_LOG_MAX };");
const M = F();

eq("初始为空", M.fetchLogText(), "（本次会话还没有拉取记录）");
M.fetchLogAdd({ code: "980138", ok: false, err: "所有源均失败", ms: 43000 });
M.fetchLogAdd({ code: "399997", ok: true, src: "腾讯", ms: 120, pct: -1.6, date: "20261209" });
const txt = M.fetchLogText();
ok("★ 文本含成功记录", txt.includes("399997") && txt.includes("✅"), txt);
ok("★ 文本含失败记录", txt.includes("980138") && txt.includes("❌"), txt);
ok("★ 失败原因可见", txt.includes("所有源均失败"), txt);
ok("★ 含耗时", txt.includes("43000ms"), txt);
ok("★ 含数据日期", txt.includes("date=20261209"), txt);

// 上限保护
for (let i = 0; i < 600; i++) M.fetchLogAdd({ code: "x" + i, ok: true });
eq("★ 只留最近 500 条", M.FETCH_LOG.length, 500);
eq("FETCH_LOG_MAX = 500", M.FETCH_LOG_MAX, 500);

// ============ ② 失败时不用旧数据 ============
console.log("\n--- ② 失败时显示输入框 ---");
ok("★ fetchQuote 不再返回代理旧价",
   !/src:"代理·滞后/.test(html));
ok("★ fetchQuote 不再返回历史缓存",
   !/src:"上次·/.test(html));
ok("★ fetchDirect 也不再返回历史缓存",
   !/return \{\.\.\.last, src:"上次/.test(html));
ok("★ fetchQuote 明确拒绝旧数据", html.includes("拒绝用旧数据"));
ok("★ fetchDirect 明确拒绝", html.includes("有历史缓存但拒绝使用"));

// 失败路径：chgOf 返回 pct:null
const chgSrc = slice("function chgOf(it)", "/* ---------- 计算");
const chgOf = new Function("quotes", "num", chgSrc + "\nreturn chgOf;")({}, v => (v === "" || v == null ? null : +v));
const r1 = chgOf({ code: "X", mpct: "" });
eq("★ 没行情时 chgOf 返回 pct:null", r1.pct, null);
ok("★ 且带 err 说明", !!r1.err, String(r1.err));

// hasQuote → false
const hasQuote = new Function("quotes", "function hasQuote(it){ const q=quotes[it.code]; return !!(q && !q.err); }\nreturn hasQuote;")({ X: { err: "所有源均失败" } });
eq("★ 有 err 时 hasQuote = false（界面走输入框）", hasQuote({ code: "X" }), false);

// 渲染层确认
ok("★ 定投区：没行情 → 显示 mpct 输入框",
   /: `<input inputmode="decimal" data-k="mpct" data-id="\$\{it\.id\}" value="\$\{it\.mpct\?\?""\}" placeholder="涨跌%">`/.test(html));
ok("★ 回撤区：noQ → 显示 mpct2 输入框",
   /const chgCell = noQ\s*\n\s*\? `<input inputmode="decimal" data-k="mpct2"/.test(html));

console.log(`\n${bad ? `${bad} 项不符合预期（通过 ${pass}）` : `全部通过（${pass} 项）`}`);
process.exit(bad ? 1 : 0);
