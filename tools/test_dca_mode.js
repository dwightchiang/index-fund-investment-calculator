// 定投窗口双模式：strict（2分钟）vs fallback（14:45 后即可）
// 用户设计：两种模式都拒绝 14:45 之前的数据
const fs = require("fs");
const html = fs.readFileSync("index.html", "utf8");
const { PROFILE_SRC, MARKET_SRC, CLOSED_SRC, DCA_SRC } = require("./_deps.js");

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
const FRESH_SRC = slice("function dcaFresh", "\n/* ---------- 中证系指数");
const SRC = PROFILE_SRC + MARKET_SRC + CLOSED_SRC + DCA_SRC + FRESH_SRC;

function mk(now, state) {
  const RD = Date;
  function FD(...a) { return a.length ? new RD(...a) : new RD(now.getTime()); }
  FD.now = () => now.getTime();
  FD.prototype = RD.prototype;
  return new Function("Date", "state", SRC +
    "\nreturn { dcaFallbackFresh, dcaModeNow, dcaFresh, FRESH_MAX_MS };")(FD, state || {});
}
function at(hh, mm) {
  const d = new Date(2026, 11, 10);   // 12-10 周四
  d.setHours(hh, mm, 0, 0);
  return d;
}
function quoteAt(now, hh, mm) {
  const d = new Date(now);
  d.setHours(hh, mm, 0, 0);
  return { price: 100, pct: 1, ts: Math.floor(d.getTime() / 1000), at: now.getTime() };
}

// ============ ① 模式读取 ============
console.log("--- ① 模式 ---");
eq("默认 strict", mk(at(14,50), {}).dcaModeNow(), "strict");
eq("state.dcaMode=fallback → fallback", mk(at(14,50), { dcaMode:"fallback" }).dcaModeNow(), "fallback");
eq("非法值 → strict", mk(at(14,50), { dcaMode:"xxx" }).dcaModeNow(), "strict");

// ============ ② ★ 硬底线：14:45 之前两种模式都不显示 ============
console.log("\n--- ② 硬底线：14:45 之前绝不显示 ---");
{
  const NOW = at(14, 50);
  for (const mode of ["strict", "fallback"]) {
    const M = mk(NOW, { dcaMode: mode });
    const q = quoteAt(NOW, 14, 30);       // 14:30 的数据
    const r = M.dcaFresh(q, null, "399296");
    eq(`${mode} 模式：14:30 的数据 → 拒绝`, r.ok, false);
    ok(`  原因提到 14:45`, /14:45/.test(r.why) || mode === "strict",
       r.why);
  }
}
{
  const NOW = at(14, 50);
  const M = mk(NOW, { dcaMode: "fallback" });
  const q = quoteAt(NOW, 14, 44);
  eq("★ fallback：14:44 的数据 → 仍拒绝（差 1 分钟也不行）",
     M.dcaFresh(q, null, "399296").ok, false);
}

// ============ ③ fallback：14:45 之后都显示 ============
console.log("\n--- ③ fallback：14:45 后可显示 ---");
{
  const NOW = at(14, 52);
  const M = mk(NOW, { dcaMode: "fallback" });
  for (const [hh, mm] of [[14,45],[14,46],[14,50]]) {
    const q = quoteAt(NOW, hh, mm);
    ok(`★ fallback：${hh}:${String(mm).padStart(2,"0")} 的数据 → 显示`,
       M.dcaFresh(q, null, "399296").ok);
  }
}
{
  const NOW = at(14, 50);
  const M = mk(NOW, { dcaMode: "fallback" });
  const q = quoteAt(NOW, 14, 45);
  const r = M.dcaFallbackFresh(q, NOW.getTime());
  ok("★ 返回 ageMs（用于标注「N 分钟前」）", typeof r.ageMs === "number", JSON.stringify(r));
  eq("  5 分钟前 → ageMs=300000", r.ageMs, 5*60*1000);
}

// ============ ④ strict：14:45 后但仍要 2 分钟 ============
console.log("\n--- ④ strict：14:45 后仍要 2 分钟 ---");
{
  const NOW = at(14, 52);
  const M = mk(NOW, { dcaMode: "strict" });
  eq("★ strict：30 秒前 → 显示", M.dcaFresh(quoteAt(NOW, 14, 51), null, "399296").ok, true);
  eq("★ strict：7 分钟前（14:45）→ 拒绝",
     M.dcaFresh(quoteAt(NOW, 14, 45), null, "399296").ok, false);
}

// ============ ⑤ 窗口外按市场阈值，不受模式影响 ============
console.log("\n--- ⑤ 窗口外 ---");
{
  const NOW = at(11, 0);           // 不在定投窗口
  const M = mk(NOW, { dcaMode: "fallback" });
  const q = quoteAt(NOW, 10, 58);  // 2 分钟前
  eq("★ 10:58 的数据在 11:00 → 显示（窗口外，走 2 分钟阈值）",
     M.dcaFresh(q, null, "399296").ok, true);
}
{
  const NOW = at(14, 20);          // 14:20 还没进窗口
  const M = mk(NOW, { dcaMode: "fallback" });
  // fallback 的 14:45 规则不生效，走 A股 2 分钟阈值
  eq("★ 14:20 + 14:15 的数据 → 拒绝（还没进窗口，走 2 分钟）",
     M.dcaFresh(quoteAt(NOW, 14, 15), null, "399296").ok, false);
}

// ============ ⑥ 跨天数据绝不用 ============
console.log("\n--- ⑥ 跨天 ---");
{
  const NOW = at(14, 50);
  const M = mk(NOW, { dcaMode: "fallback" });
  const y = new Date(NOW); y.setDate(y.getDate() - 1); y.setHours(14, 50, 0, 0);
  const q = { price: 100, pct: 1, ts: Math.floor(y.getTime()/1000), at: NOW.getTime() };
  const r = M.dcaFresh(q, null, "399296");
  eq("★ 昨天的 14:50 数据 → 拒绝（跨天）", r.ok, false);
  ok("  原因说明不是今天", /不是今天/.test(r.why), r.why);
}

// ============ ⑦ 源码接线 ============
console.log("\n--- ⑦ 接线 ---");
ok("★ 有 DCA_FALLBACK 配置", html.includes("const DCA_FALLBACK"));
ok("★ 14:45 硬底线", /fromHm: 1445/.test(html));
ok("★ 有 dcaModeNow", html.includes("function dcaModeNow"));
ok("★ 有 dcaFallbackFresh", html.includes("function dcaFallbackFresh"));
ok("★ 设置页有切换按钮", html.includes('id="dcaModeStrict"') && html.includes('id="dcaModeFallback"'));
ok("★ 默认 strict", /state\.dcaMode === "fallback"\) \? "fallback" : "strict"/.test(html));
ok("★ dcaFresh 在窗口内走 fallback", /inWin && dcaModeNow\(\) === "fallback"/.test(html));


// ============ ⑧ 状态栏一键切换 ============
console.log("\n--- ⑧ 状态栏入口 ---");
ok("★ 状态栏有 btnMode 按钮", html.includes('id="btnMode"'));
ok("★ 点击切换 dcaMode", /state\.dcaMode = \(state\.dcaMode === "fallback"\) \? "strict" : "fallback";/.test(html));
ok("★ 按钮文字跟随模式", /mb\.textContent = mode === "fallback" \? "兜底" : "严格"/.test(html));
ok("★ 切换后提示当前模式", html.includes("已切到兜底") && html.includes("已切到严格"));
ok("★ 兜底模式按钮高亮", /mb\.classList\.toggle\("on", mode === "fallback"\)/.test(html));
ok("★ 设置页标题更醒目", html.includes("⚙ 定投窗口判定"));
ok("★ 说明里不用 Markdown 的 **", !/两种模式都\*\*/.test(html));

console.log(`\n${bad ? `${bad} 项不符合预期（通过 ${pass}）` : `全部通过（${pass} 项）`}`);
process.exit(bad ? 1 : 0);
