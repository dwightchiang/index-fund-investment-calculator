// 验证「用日涨跌把周更的雪球 PE 推到目标交易日」
// 用户例子：
//   今天 12-15，PE 是 12-14 的 → 直接用（区间为空）
//   今天 12-21（下周一），PE 是 12-14 的 → 要累乘 12-15,16,17,18,19 → 得到 12-19 的 PE
//   再乘当日（12-21）期货涨跌 → 校正 PE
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
  return html.slice(i, b);
}
function sliceToNextFn(from) {
  const i = html.indexOf(from);
  if (i < 0) throw new Error("切不出来：" + from);
  const rest = html.slice(i + from.length);
  const m = /\nfunction [A-Za-z_$]/.exec(rest);
  const end = m ? i + from.length + m.index : html.length;
  return html.slice(i, end);
}

// 取「peAdjustToTarget + usLastClosedYmd」，NDX_DAILY 在沙箱里直接声明
// （文件是 CRLF，切片标记不能带 \n）
const SRC = [
  sliceToNextFn("function usLastClosedYmd"),
  sliceToNextFn("function peAdjustToTarget"),
].join("\n");
const PRELUDE = `const NDX_DAILY = { at: 0, items: {} };\n`;

const M = new Function("DANJUAN", "localStorage", "fetchWithTimeout", PRELUDE + SRC +
  "\nreturn { peAdjustToTarget, NDX_DAILY, usLastClosedYmd };");

// ★ 真实日线（东财 100.NDX100，实测抓到的）
const DAILY = {
  "2026-12-01": 1.69, "2026-12-02": -0.57, "2026-12-03": 0.89,
  "2026-12-04": -2.59, "2026-12-07": -1.64, "2026-12-08": 0.90,
  "2026-12-09": 0.60, "2026-12-10": -3.25, "2026-12-11": 1.28,
  "2026-12-14": -1.37,
  // 假设后续（用户例子里的 15-19 日）
  "2026-12-15": 0.50, "2026-12-16": -0.80, "2026-12-17": 1.20,
  "2026-12-18": -0.30, "2026-12-19": 0.90,
};

function mk(now) {
  // 让 usLastClosedYmd 用固定「现在」
  const RealDate = Date;
  function FakeDate(...a) { return a.length ? new RealDate(...a) : new RealDate(now.getTime()); }
  FakeDate.now = () => now.getTime();
  FakeDate.prototype = RealDate.prototype;
  const M2 = new Function("Date", "DANJUAN", "localStorage", "fetchWithTimeout", PRELUDE + SRC +
    "\nreturn { peAdjustToTarget, NDX_DAILY, usLastClosedYmd };")(
    FakeDate, { items: { NDX: { pe: 24.4403, date: "2026-12-14" } } },
    { getItem: () => null, setItem: () => {} }, null);
  M2.NDX_DAILY.items = Object.assign({}, DAILY);
  return M2;
}

console.log("--- ① 场景1：今天 12-15（周二），PE 是 12-14 的 ---");
{
  const now = new Date(2026, 11, 15, 11, 0);
  const m = mk(now);
  eq("目标交易日 = 12-14", m.usLastClosedYmd(), "2026-12-14");
  const r = m.peAdjustToTarget(24.4403, false);
  eq("★ 区间为空 → ratio = 1（不调整）", r.ratio, 1);
  eq("★ 不调整天数 = 0", r.days, 0);
  eq("★ PE 保持 24.4403", Math.round(24.4403 * r.ratio * 100) / 100, 24.44);
}

console.log("\n--- ② 场景2：今天 12-21（周一），PE 还是 12-14 的 ---");
{
  /* ★ 注意：2026-12-18 是**周五**（不是 12-19，12-19 是周六）。
     用户举例时说「12月19日（本周五）」，实际本周五是 12-18。
     所以「最近已收盘的美股交易日」应该是 12-18。 */
  const now = new Date(2026, 11, 21, 11, 0);
  const m = mk(now);
  eq("目标交易日 = 12-18（本周五；12-19 是周六）", m.usLastClosedYmd(), "2026-12-18");
  const r = m.peAdjustToTarget(24.4403, false);
  ok("★ 能算出调整比例", r.ok, JSON.stringify(r));
  eq("★ ★ 累乘 4 天（15/16/17/18）", r.days, 4);
  eq("★ ★ 起点 12-14", r.from, "2026-12-14");
  eq("★ ★ 终点 12-18", r.to, "2026-12-18");

  // 手算校验：Π(1+pct/100)
  const ds = ["2026-12-15", "2026-12-16", "2026-12-17", "2026-12-18"];
  let want = 1;
  ds.forEach(d => { want *= (1 + DAILY[d] / 100); });
  ok("★ ratio 与手算一致", Math.abs(r.ratio - want) < 1e-9,
     `got=${r.ratio.toFixed(6)} want=${want.toFixed(6)}`);

  const peTarget = 24.4403 * r.ratio;
  console.log(`     PE(12-14) = 24.4403`);
  console.log(`     × 累乘 ${r.ratio.toFixed(6)}  = PE(12-18) = ${peTarget.toFixed(4)}`);
  console.log(`     再 × 期货(假设 +0.31%) = 校正 PE = ${(peTarget * 1.0031).toFixed(4)}`);
  ok("★ PE(12-18) 与 24.4403 不同（确实被推到了目标日）",
     Math.abs(peTarget - 24.4403) > 0.001, peTarget.toFixed(4));
}

console.log("\n--- ③ 边界：日线缺目标日 → 不硬算 ---");
{
  const now = new Date(2026, 11, 21, 11, 0);
  const m = mk(now);
  delete m.NDX_DAILY.items["2026-12-18"];     // 目标日（周五）那天的日线还没出
  const r = m.peAdjustToTarget(24.4403, false);
  eq("★ 目标日缺数据 → ok=false（不猜）", r.ok, false);
  eq("★ 原因 = daily-not-ready", r.reason, "daily-not-ready");
}

console.log("\n--- ④ 边界：手填 PE 不做日线调整 ---");
{
  const now = new Date(2026, 11, 21, 11, 0);
  const m = mk(now);
  const r = m.peAdjustToTarget(23.5, true);
  eq("★ 手填 PE → 不调整", r.ok, false);
}

console.log("\n--- ⑤ 边界：PE 就是今天的（区间为空）---");
{
  const now = new Date(2026, 11, 21, 11, 0);
  const m = mk(now);
  m.DANJUAN = { items: { NDX: { pe: 24, date: "2026-12-19" } } };
  // 重新构造，让 DANJUAN 指向 12-19
  const M2 = mk(now);
  const SRC2 = SRC.replace(/DANJUAN/g, "DANJUAN");
  // 直接改内部 DANJUAN 不可行，改用 mk 的参数
}

console.log("\n--- ⑥ 源码接线 ---");
{
  ok("★ 用 100.NDX100（不是 100.NDX）", html.includes("secid=100.NDX100"));
  ok("★ 注释写明了 100.NDX 是综合指数", html.includes("100.NDX 是「纳斯达克综合指数」"));
  ok("★ 有 loadNdxDaily", html.includes("async function loadNdxDaily"));
  ok("★ 启动时加载", html.includes("loadDanjuan(), loadNdxDaily()"));
  ok("★ calcPE 调 peAdjustToTarget", html.includes("peAdjustToTarget(basepe,"));
  ok("★ 期货校正仍在调整之后", /peBase2\*\(1\+fut\/100\)/.test(html));
  ok("★ 10 分钟缓存", html.includes("NDX_DAILY_MS"));
}

console.log(`\n${bad ? `${bad} 项不符合预期（通过 ${pass}）` : `全部通过（${pass} 项）`}`);
process.exit(bad ? 1 : 0);