// 只测纯函数：futCloseOnOrBefore 的日期匹配逻辑
// （不跑 loadAfterHours，避免 vm 里 setTimeout 挂住）
const fs = require("fs");
const path = require("path");

const html = fs.readFileSync("index.html", "utf8");
function slice(a, b) {
  const i = html.indexOf(a), j = html.indexOf(b, i + 1);
  if (i < 0 || j < 0) throw new Error("切不出来：" + a);
  return html.slice(i, j);
}

const code = `
const FUT_DAILY_CACHE = "dca-fut-daily";
let FUT_DAILY = null;
${slice("function futDailyFromLS", "async function fetchFutDailyClose")}
${slice("function futCloseOnOrBefore", "/* 缓存多久算新鲜")}
module.exports = { futCloseOnOrBefore, setTab: t => { FUT_DAILY = t; } };
`;

const store = new Map();
global.localStorage = {
  getItem: k => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: k => store.delete(k),
};
fs.writeFileSync("_pf.js", code);
const m = require(path.resolve("_pf.js"));

let bad = 0, pass = 0;
const check = (name, cond, extra) => {
  cond ? pass++ : bad++;
  console.log(`${cond ? "✓" : "✗"} ${name}` + (cond || !extra ? "" : `\n    ${extra}`));
};

const tab = {
  at: Date.now(),
  n: 5,
  dates: ["2026-11-28", "2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04"],
  map: { "2026-11-28": 26800, "2026-12-01": 27543.25, "2026-12-02": 27376,
         "2026-12-03": 27655.25, "2026-12-04": 27189.75 },
  date: "2026-12-04", close: 27189.75,
};
m.setTab(tab);

console.log("日线表：11-28 / 12-01 / 12-02 / 12-03 / 12-04\n");

// ① 精确命中
let r = m.futCloseOnOrBefore("2026-12-03");
check("★ 查 12-03 → 精确命中 12-03", r && r.date === "2026-12-03", JSON.stringify(r));
check("★ 返回的 close 是那天的", r && r.close === 27655.25, r && r.close);

// ② 查最新一天
r = m.futCloseOnOrBefore("2026-12-04");
check("查 12-04 → 命中 12-04", r && r.date === "2026-12-04", JSON.stringify(r));

// ③ 查不存在的日期 → 取「不晚于」的最近一根
r = m.futCloseOnOrBefore("2026-11-30");
check("★ 查 11-30（周一，日线缺）→ 退回 11-28", r && r.date === "2026-11-28", JSON.stringify(r));

// ④ 查比所有数据都早 → null
r = m.futCloseOnOrBefore("2026-01-01");
check("查 2026-01-01（比全表都早）→ null", r === null, JSON.stringify(r));

// ⑤ 查比所有数据都晚 → 取最后一根
r = m.futCloseOnOrBefore("2027-06-01");
check("查未来日期 → 取最后一根", r && r.date === "2026-12-04", JSON.stringify(r));

// ⑥ ★ 关键：必须能拿到「PE 那天」而不是「最后一根」
r = m.futCloseOnOrBefore("2026-12-03");
check("★ 关键：PE=12-03 时基准是 12-03（27655.25），不是最后一根（27189.75）",
      r && r.close === 27655.25 && r.close !== tab.close,
      `得到 ${r && r.close}，最后一根 ${tab.close}`);

// ⑦ 空输入
check("空字符串 → null", m.futCloseOnOrBefore("") === null);
check("undefined → null", m.futCloseOnOrBefore(undefined) === null);

// ⑧ 表为空
m.setTab(null);
store.clear();
check("没有日线表 → null", m.futCloseOnOrBefore("2026-12-03") === null);

// ⑨ 实际算一遍涨跌，验证方向正确
m.setTab(tab);
const last = 27201.7;
const base = m.futCloseOnOrBefore("2026-12-03");
const pct = (last / base.close - 1) * 100;
const oldPct = (last / tab.close - 1) * 100;
console.log(`\n  期货最新 ${last}：`);
console.log(`    用 PE 日 12-03 (${base.close}) → ${pct.toFixed(2)}%   ✓ 正确`);
console.log(`    用最后一根 12-04 (${tab.close}) → ${oldPct.toFixed(2)}%   ✗ 旧 bug`);
check("★ 修复后方向正确（跌，负数）", pct < 0, pct.toFixed(2) + "%");
check("★ 旧实现方向相反（涨，正数）", oldPct > 0, oldPct.toFixed(2) + "%");
check("★ 两者差距 >1.5 个百分点（说明这个 bug 影响很大）",
      Math.abs(pct - oldPct) > 1.5, Math.abs(pct - oldPct).toFixed(2));

console.log(`\n${bad ? `${bad} 项不符合预期（通过 ${pass}）` : `全部通过（${pass} 项）`}`);
fs.unlinkSync("_pf.js");
process.exit(bad ? 1 : 0);
