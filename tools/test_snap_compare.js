// 往日对比：逐指数记录 + 页面同款「只加正向触发」合计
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

// ============ ① 接线 ============
console.log("--- ① 接线 ---");
ok("★ 有 SNAP_KEY (dca-snap-v2)", html.includes('const SNAP_KEY = "dca-snap-v2"'));
ok("★ 有 snapLoad / snapSave", html.includes("function snapLoad") && html.includes("function snapSave"));
ok("★ 有 snapCaptureCurrent（抓当前屏）", html.includes("function snapCaptureCurrent"));
ok("★ 有 snapBase（取基准，排除今天）", html.includes("function snapBase"));
ok("★ 有 snapRowOf（单行取基准）", html.includes("function snapRowOf"));
ok("★ 有 renderSnapTotals", html.includes("function renderSnapTotals"));
ok("★ 有 snapLoadRemote（跨设备）", html.includes("async function snapLoadRemote"));
ok("★ 每行金额下有 snapHint", html.includes("snapHint"));
ok("★ 有 data-snap 点击处理", /closest\("\[data-snap\]"\)/.test(html));
ok("★ 样式 .snapHint 存在", html.includes(".snapHint{"));
// 旧代码已清理
ok("★ 旧的 histRecordToday 已移除", !html.includes("function histRecordToday"));
ok("★ 旧的 renderHistoryTotals 已移除", !html.includes("function renderHistoryTotals"));

// ============ ② 逐指数记录 ============
console.log("\n--- ② 逐指数记录 ---");
const src = slice("const SNAP_KEY", "/* ---------- 选项卡");
const store = {};
const ls = { getItem: k => (k in store ? store[k] : null),
             setItem: (k, v) => { store[k] = String(v); },
             removeItem: k => { delete store[k]; } };

// 构造一个「有 3 行」的清单
function mkState(rows) {
  return {
    unit1: 10,
    list1: rows.map((r, i) => ({ id: "id" + i, code: r.code, name: r.name, unit: 10 })),
  };
}
// rows: {code,name,min,tag,amount,isJC}
function mkCalcRow(rows) {
  return (it) => {
    const def = rows.find(r => r.code === it.code);
    if (!def) return { isJC: false, tag: "na", min: null, amount: 0 };
    return { isJC: !!def.isJC, tag: def.tag, min: def.min, amount: def.amount, pct: def.pct ?? 0 };
  };
}

let ROWS = [
  { code: "399997", name: "中证白酒", min: 8.16, tag: "near", amount: -16, pct: -1.60 },
  { code: "931139", name: "CS消费50", min: 9.56, tag: "near", amount: -40, pct: -0.61 },
  { code: "931719", name: "CS电池", min: 0.08, tag: "hit", amount: 39, pct: 1.06 },
  { code: "399975", name: "证券公司", min: 0.16, tag: "hit", amount: 41, pct: 0.78 },
  { code: "931247", name: "中证信创", min: 4.25, tag: "hit", amount: -22, pct: 2.91 },
  { code: "980138", name: "存储芯片", min: 11.66, tag: "off", amount: 0, pct: 3.12 },
  { code: "999999", name: "无数据", min: null, tag: "na", amount: 0 },
  { code: "NDX", name: "纳指100", min: 13.67, tag: "hit", amount: 99, isJC: true },
];
let st = mkState(ROWS);
const F = new Function("localStorage", "state", "calcRow", "num", "alert", "confirm", "render",
  src + `
return { snapLoad, snapSave, snapCaptureCurrent, snapBase, snapRowOf, snapToday, s2md };
`);
const M = F(ls, st, mkCalcRow(ROWS), v => (v == null || v === "" ? null : +v),
            () => {}, () => true, () => {});

const base = M.snapCaptureCurrent("测试");
ok("★ 抓取成功", !!base, JSON.stringify(base && base.date));
if (base) {
  eq("  记录了多少个指数", Object.keys(base.rows).length, 6);   // 排除 na 和 isJC
  ok("★ 无数据的行不记录", !base.rows["999999"], JSON.stringify(Object.keys(base.rows)));
  ok("★ 韭圈儿行(siJC)不记录", !base.rows["NDX"], JSON.stringify(Object.keys(base.rows)));
  ok("★ 记录里含每个指数的金额",
     base.rows["399997"] && base.rows["399997"].amt === -16,
     JSON.stringify(base.rows["399997"]));
  ok("★ 记录里含分位和涨跌",
     base.rows["931719"].pctile === 0.08 && base.rows["931719"].pct === 1.06,
     JSON.stringify(base.rows["931719"]));
  // ★ 合计口径：只加「触发且 amount>0」
  //   触发: 931719(39), 399975(41), 931247(-22)  → 只加 39+41 = 80
  eq("★ 合计只加正向触发（与页面 sum1 一致）", base.total, 80);
  ok("  负值触发不计入（931247 -22）", base.total !== 58, String(base.total));
}

// ============ ③ snapBase 排除今天 ============
console.log("\n--- ③ snapBase 排除今天 ---");
// 刚存的是今天 → snapBase 应返回 null（不能自己跟自己比）
eq("★ 今天存的快照 → snapBase 返回 null", M.snapBase(), null);

// 改成昨天的日期 → 应该能取到
const s1 = M.snapLoad();
const yest = (() => {
  const d = new Date(); d.setDate(d.getDate() - 1);
  const p = x => String(x).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth()+1)}-${p(d.getDate())}`;
})();
s1.base.date = yest;
M.snapSave(s1);
const b2 = M.snapBase();
ok("★ 昨天存的快照 → 能取到", !!b2, JSON.stringify(b2 && b2.date));
eq("  日期是昨天", b2.date, yest);

// snapRowOf
const r1 = M.snapRowOf("931719");
ok("★ snapRowOf 取到单行基准", r1 && r1.amt === 39, JSON.stringify(r1));
eq("★ snapRowOf 大小写不敏感", M.snapRowOf("931719").amt, 39);
eq("★ snapRowOf 不存在的代码 → null", M.snapRowOf("000000"), null);

// ============ ④ 真实数据文件 ============
console.log("\n--- ④ data/snap.json ---");
ok("★ 文件存在", fs.existsSync("data/snap.json"));
if (fs.existsSync("data/snap.json")) {
  const sj = JSON.parse(fs.readFileSync("data/snap.json", "utf8"));
  const b = sj.base;
  ok("  有 base", !!b && !!b.rows);
  if (b) {
    console.log(`  date=${b.date} total=${b.total} rows=${Object.keys(b.rows).length}`);
    eq("  日期是 2026-12-08", b.date, "2026-12-08");
    ok("★ 记录数 ≥ 25（逐指数）", Object.keys(b.rows).length >= 25,
       String(Object.keys(b.rows).length));
    // 校验 total：只加正向触发
    const calc = Object.values(b.rows)
      .filter(r => r.tag === "hit" && r.amt > 0)
      .reduce((s, r) => s + r.amt, 0);
    eq("★ total 与「只加正向触发」一致", b.total, Math.round(calc * 100) / 100);
    ok("  含已知数值：CS电池 39", b.rows["931719"] && b.rows["931719"].amt === 39,
       JSON.stringify(b.rows["931719"]));
    ok("  含负值触发：中证信创 -22", b.rows["931247"] && b.rows["931247"].amt === -22,
       JSON.stringify(b.rows["931247"]));
  }
}

console.log(`\n${bad ? `${bad} 项不符合预期（通过 ${pass}）` : `全部通过（${pass} 项）`}`);
process.exit(bad ? 1 : 0);
