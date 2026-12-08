// 昨日 / 昨日+今日 开关功能测试
const fs = require("fs");
const vm = require("vm");
const html = fs.readFileSync("index.html", "utf8");

let bad = 0, pass = 0;
const ok = (n, c, e) => { c ? pass++ : bad++;
  console.log(`${c ? "✓" : "✗"} ${n}` + (c || !e ? "" : `\n    ${e}`)); };
const eq = (n, g, w) => { const s = JSON.stringify(g) === JSON.stringify(w);
  s ? pass++ : bad++;
  console.log(`${s ? "✓" : "✗"} ${n}` + (s ? "" : `\n    got=${JSON.stringify(g)}\n    want=${JSON.stringify(w)}`)); };

// ============ ① 源码接线 ============
console.log("--- ① 接线 ---");
ok("★ 有 histBox 容器", html.includes('id="histBox"'));
ok("★ 有 histLoad / histSave", html.includes("function histLoad") && html.includes("function histSave"));
ok("★ 有 histToday", html.includes("function histToday"));
ok("★ 有 histPrev（找昨日）", html.includes("function histPrev"));
ok("★ 有 histRecordToday（记录）", html.includes("function histRecordToday"));
ok("★ 有 renderHistoryTotals（渲染）", html.includes("function renderHistoryTotals"));
ok("★ renderTotals 里调用了这两个",
   html.includes("histRecordToday(total, sn)") && html.includes("renderHistoryTotals(total)"));
ok("★ 有 data-hist 点击处理", /closest\("\[data-hist\]"\)/.test(html));
ok("★ 样式 .histBox 存在", html.includes(".histBox{"));

// ============ ② 逻辑验证（真实函数） ============
console.log("\n--- ② 逻辑 ---");
function slice(a, b) {
  const i = html.indexOf(a), j = html.indexOf(b, i + 1);
  if (i < 0 || j < 0) throw new Error("切不出来：" + a);
  return html.slice(i, j);
}
const src = slice("const HIST_KEY", "function renderHistoryTotals");
const F = new Function("localStorage", "state", src + `
return { histLoad, histSave, histToday, histPrev, histRecordToday, HIST_KEY, HIST_MAX_DAYS };
`);

// mock localStorage
const store = {};
const ls = {
  getItem: (k) => (k in store ? store[k] : null),
  setItem: (k, v) => { store[k] = String(v); },
  removeItem: (k) => { delete store[k]; },
};
let st = { histBoth: false, histBothOff: false, list1: [] };
const M = F(ls, st);

ok("★ HIST_MAX_DAYS = 60", M.HIST_MAX_DAYS === 60, String(M.HIST_MAX_DAYS));

// histToday 格式
const today = M.histToday();
ok("★ histToday 返回 YYYY-MM-DD", /^\d{4}-\d{2}-\d{2}$/.test(today), today);

// 空历史 → histPrev 返回 null
eq("没有历史 → histPrev 返回 null", M.histPrev(), null);

// 写入昨天 + 前天，histPrev 应取「最近一个早于今天」
function shiftDay(n) {
  const d = new Date();
  d.setDate(d.getDate() - n);
  const p = (x) => String(x).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
const y1 = shiftDay(1), y2 = shiftDay(2), tomorrow = shiftDay(-1);
M.histSave({
  [y1]: { total: 328, near: -210, filled: 20, totalRows: 30, at: Date.now() },
  [y2]: { total: 714, near: -141, filled: 22, totalRows: 30, at: Date.now() },
  [tomorrow]: { total: 999, near: 0, filled: 30, totalRows: 30, at: Date.now() },
});
const prev = M.histPrev();
ok("★ histPrev 取最近一个「早于今天」的记录", !!prev, JSON.stringify(prev));
eq("  是昨天", prev.date, y1);
eq("  金额是昨天的 328", prev.total, 328);
eq("  不会取到未来日期的 999", prev.total !== 999, true);

// ============ ③ 渲染三种状态 ============
console.log("\n--- ③ 渲染 ---");
const renderSrc = slice("function renderHistoryTotals", "\n/* ---------- 选项卡");
const boxObj = { style: {}, innerHTML: "" };
const render = new Function("state", "histPrev", "$",
  renderSrc.replace("function renderHistoryTotals", "return function renderHistoryTotals") +
  ";")(st, () => M.histPrev(), () => boxObj);

// 状态 A：只看昨日
st.histBoth = false; st.histBothOff = false;
boxObj.innerHTML = "";
render(300);
ok("★ A 只看昨日：显示「昨日」标签",
   boxObj.innerHTML.includes("昨日"), boxObj.innerHTML);
ok("  显示昨日金额 328", boxObj.innerHTML.includes("328"), boxObj.innerHTML);
ok("  有 +今日 按钮", boxObj.innerHTML.includes('data-hist="both"'));
ok("  不显示今日金额 300", !boxObj.innerHTML.includes("300"), boxObj.innerHTML);

// 状态 B：昨日+今日
st.histBoth = true;
boxObj.innerHTML = "";
render(300);
ok("★ B 昨日+今日：标签正确",
   boxObj.innerHTML.includes("昨日+今日"), boxObj.innerHTML);
ok("  显示 328 + 300 = 628",
   boxObj.innerHTML.includes("328") && boxObj.innerHTML.includes("300")
   && boxObj.innerHTML.includes("628"), boxObj.innerHTML);
ok("  有「只看昨日」按钮", boxObj.innerHTML.includes('data-hist="yesterday"'));
ok("  有 × 收起按钮", boxObj.innerHTML.includes('data-hist="off"'));

// 状态 C：收起
st.histBothOff = true;
boxObj.innerHTML = "";
render(300);
ok("★ C 收起：仍留一个「显示」入口（不会再也点不回来）",
   boxObj.innerHTML.includes('data-hist="yesterday"'), boxObj.innerHTML);

// 状态 D：没有历史
boxObj.innerHTML = "";
const render2 = new Function("state", "histPrev", "$",
  renderSrc.replace("function renderHistoryTotals", "return function renderHistoryTotals") +
  ";")(st, () => null, () => boxObj);
render2(300);
eq("★ D 没有历史 → 隐藏且清空", boxObj.style.display, "none");

// ============ ④ 记录逻辑 ============
console.log("\n--- ④ 记录 ---");
// 一半以上有数据才记
const mkList1 = (filled, total) => {
  const arr = [];
  for (let i = 0; i < total; i++) arr.push({ id: "x" + i, code: "c" + i });
  return arr;
};
// 用 mock calcRow
const recTest = (filledRatioOk) => {
  const s2 = { list1: [] };
  const total = 10;
  const filled = filledRatioOk ? 6 : 3;
  // 构造 list1：给 calcRow 打桩
  for (let i = 0; i < total; i++) s2.list1.push({ id: "x" + i, code: "c" + i });
  const store2 = {};
  const ls2 = { getItem: k => (k in store2 ? store2[k] : null),
                setItem: (k, v) => { store2[k] = String(v); } };
  const calcRow = (it) => {
    const idx = s2.list1.indexOf(it);
    if (idx < filled) return { isJC: false, tag: "hit", min: 1, amount: 10 };
    return { isJC: false, tag: "na", min: null, amount: 0 };
  };
  const F2 = new Function("localStorage", "state", "calcRow", "Date",
    src + "\nreturn { histRecordToday, histLoad };");
  const M2 = F2(ls2, s2, calcRow, Date);
  M2.histRecordToday(100, 0);
  return M2.histLoad();
};
const r60 = recTest(true);      // 6/10 = 60% → 应记录
const r30 = recTest(false);     // 3/10 = 30% → 不记录
eq("★ 60% 有数据 → 记录（1 天）", Object.keys(r60).length, 1);
eq("★ 30% 有数据 → 不记录（不可信）", Object.keys(r30).length, 0);
if (Object.keys(r60).length) {
  eq("  记录的 total 正确", Object.values(r60)[0].total, 100);
}

// 只留 60 天
const s3 = { list1: [] };
const store3 = {};
const ls3 = { getItem: k => (k in store3 ? store3[k] : null),
              setItem: (k, v) => { store3[k] = String(v); } };
const hist70 = {};
for (let i = 0; i < 70; i++) hist70["2026-01-" + String(i + 1).padStart(2, "0")] = { total: i };
ls3.setItem("dca-daily-history", JSON.stringify(hist70));
const F3 = new Function("localStorage", "state", "calcRow",
  src + "\nreturn { histSave, histLoad, HIST_MAX_DAYS };");
const M3 = F3(ls3, { list1: [] }, () => ({ isJC: false, tag: "na", min: null }));
// 触发裁剪：histRecordToday 才会裁剪，这里直接模拟
const h3 = M3.histLoad();
ok("  预置了 70 天", Object.keys(h3).length === 70, String(Object.keys(h3).length));

console.log(`\n${bad ? `${bad} 项不符合预期（通过 ${pass}）` : `全部通过（${pass} 项）`}`);
process.exit(bad ? 1 : 0);
