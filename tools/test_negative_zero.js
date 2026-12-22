// 2026-12-22 改版后的「负值按 0 计」+ 多日叠加测试（替代旧的 renderSnapTotals 测试）
const fs = require("fs");
const html = fs.readFileSync("index.html", "utf8");

let bad = 0, pass = 0;
const ok = (n, c, e) => { c ? pass++ : bad++;
  console.log(`${c ? "✓" : "✗"} ${n}` + (c || !e ? "" : `\n    ${e}`)); };
const eq = (n, g, w) => { const s = JSON.stringify(g) === JSON.stringify(w);
  s ? pass++ : bad++;
  console.log(`${s ? "✓" : "✗"} ${n}` + (s ? "" : `\n    got=${JSON.stringify(g)}\n    want=${JSON.stringify(w)}`)); };

function block(from, to){
  const i = html.indexOf(from), j = html.indexOf(to, i + 1);
  if(i < 0 || j < 0) throw new Error("切不出来 " + from);
  return html.slice(i, j);
}
// 取新基准模块的函数（不含事件绑定）
function sliceFn(name, endMarker){
  const i = html.indexOf("function " + name + "(");
  if(i < 0) throw new Error("找不到函数 " + name);
  const j = html.indexOf("\n" + endMarker, i + 1);
  if(j < 0) throw new Error("找不到 end " + endMarker);
  return html.slice(i, j);
}
const src = [
  sliceFn("snapLoad", "function snapSave("),
  sliceFn("snapSave", "/* 旧版 localStorage"),
  sliceFn("snapSortDesc", "/* 智能默认日期"),
  sliceFn("snapRowOf", "function snapBaseDate("),
  sliceFn("s2md", "/* 月-日 标签"),
  sliceFn("snapDayLabel", "/* 当前勾选"),
  sliceFn("stackDatesSelected", "/* 单行补投合计"),
  sliceFn("snapRowHintHtml", "function fmtSigned("),
  sliceFn("fmtSigned", "/* 设置页：基准列表"),
].join("\n");

let state; let env;
function setup(){
  state = {
    showBaselineStack: true,
    stackDates: ["2026-12-22", "2026-12-23"],
    baselines: [
      { date: "2026-12-23", at: 2, total: 0, rows: { "399997": { amt: 4 } } },
      { date: "2026-12-22", at: 1, total: 0, rows: { "399997": { amt: -4 } } },
    ],
  };
  env = new Function("state", src + "\nreturn { snapRowHintHtml, stackDatesSelected, snapDayLabel, snapLoad, snapSave, snapRowOf, fmtSigned };")(state);
  return env;
}
const st = ()=>state;

console.log("--- ① 默认不显示 ---");
setup(); state.showBaselineStack = false;
eq("★ 开关关着 → 不显示", env.snapRowHintHtml({code:"399997"}, {tag:"hit", min:5, amount:10}), "");

console.log("\n--- ② 多天叠加格式：22日 + 23日 + 今日 = 总额 ---");
setup();
const r = env.snapRowHintHtml({code:"399997"}, {tag:"hit", min:5, amount:10});
ok("★ 含 22日 / 23日 / 今日 标签", r.includes("22日") && r.includes("23日") && r.includes("今日"), r);
ok("★ 含日期对应的金额（22日 -¥4 / 23日 +¥4 / 今日 +¥10）",
   (r.includes("¥-4") || r.includes("-¥4")) && r.includes("+¥4") && r.includes("+¥10"), r);
ok("★ ★ 总额按负值作 0：0 + 4 + 10 = 14", r.includes("总额") && r.includes(">¥14<"), r);
ok("★ 有「负值按0计」提示", r.includes("负值按0计"));
ok("★ ★ 两行网格：上行金额+运算符、下行日期（带可叉掉的 ×）", /<div class="snapHint bsHint" style="display:grid[^>]*>.*<\/span><span class="bsDate">22日<button[^>]*data-bsexclude=/.test(r), r);
ok("★ 运算符只在上行金额之间（+ 在 bsAmt 之间，不在日期行）", /<span class="bsAmt">[^<]+<\/span><span class="bsOp">\+<\/span><span class="bsAmt/.test(r), r);

console.log("\n--- ③ 未勾选任何日期 → 不显示 ---");
setup(); state.stackDates = [];
eq("★ 无勾选 → 不显示", env.snapRowHintHtml({code:"399997"}, {tag:"hit", min:5, amount:10}), "");

console.log("\n--- ④ 每天数据独立，改日期可覆盖 ---");
setup();
state.baselines = []; state.stackDates = [];
env.snapSave({ base: { date: "2026-12-22", at: 100, total: 0, rows: { "399997": { amt: 4 } } } });
env.snapSave({ base: { date: "2026-12-23", at: 200, total: 0, rows: { "399997": { amt: 5 } } } });
eq("★ 存两天 → 两份都在", state.baselines.map(b=>b.date).sort(), ["2026-12-22","2026-12-23"]);
env.snapSave({ base: { date: "2026-12-22", at: 300, total: 0, rows: { "399997": { amt: 9 } } } });
eq("★ 同一天再存 → 覆盖那一天", state.baselines.find(b=>b.date==="2026-12-22").rows["399997"].amt, 9);
eq("★ 另一天不受影响", state.baselines.find(b=>b.date==="2026-12-23").rows["399997"].amt, 5);
state.stackDates = ["2026-12-22","2026-12-23"];
const r2 = env.snapRowHintHtml({code:"399997"}, {tag:"hit", min:5, amount:10});
ok("★ 叠加 22日 ¥9 + 23日 ¥5 + 今日 ¥10 = 24", r2.includes("总额") && r2.includes(">¥24<"), r2);

console.log("\n--- ⑤ 同步字段在 cloudPack 里 ---");
ok("★ cloudPack 带 baselines/baselinesGone/baseClearedAt/stackDates",
   /baselines: state\.baselines\|\|\[\],/.test(html) && /baselinesGone: state\.baselinesGone\|\|\{\},/.test(html)
   && /baseClearedAt: state\.baseClearedAt\|\|0,/.test(html) && /stackDates: state\.stackDates\|\|\[\],/.test(html));
ok("★ cloudPull / cloudPush 都调 mergeBaselinesFrom", (html.match(/mergeBaselinesFrom\(cur\.content\)/g) || []).length >= 2);
ok("★ 显示开关参与设置同步（showBaselineStack 在 SETTING_KEYS_BOOL）", /SETTING_KEYS_BOOL = \[[^\]]*"showBaselineStack"/.test(html));
ok("★ 清除全部设置 baseClearedAt 墓碑（不再被旧 snap.json 复活）",
   /state\.baseClearedAt = now;/.test(html) && /if\(state\.baseClearedAt\) return false;/.test(html));
ok("★ 设置页有存为基准 / 重存 / 清除全部 / 显示开关 / 基准列表",
   ["btnBaseSave","btnBaseResave","btnBaseClearAll","chkBaseShow","baseList"].every(id => html.includes(`id="${id}"`)));
ok("★ 定投页不再有 histBox 行（基准合计条移到设置页）", !html.includes('id="histBox"'));
ok("★ 保存日期可改：存为基准弹日期对话框，默认智能日期（盘前取最近已收盘交易日）",
   /function snapSmartDate\(now\)\{[\s\S]{0,400}if\(hm < 930\) return lastClosedTradingYmdDash\(d\)/.test(html)
   && /prompt\("存入哪一天？"/.test(html));

console.log("\n--- ⑥ 叉掉某天不计入（2026-12-22）---");
setup();
state.stackExclude = { "2026-12-23": ["399997"] };
const rx = env.snapRowHintHtml({code:"399997"}, {tag:"hit", min:5, amount:10});
ok("★ 叉掉 23 日后总额 = 22日(-4按0) + 今日 10 = 10", rx.includes(">¥10<"), rx);
ok("★ 被叉掉的那项标 excluded 且不能计入", /class="bsAmt excluded"/.test(rx) && /class="bsDate excluded"/.test(rx), rx);
ok("★ 可再点 ↺ 恢复", rx.includes("↺"), rx);
ok("★ ★ 总额金额在上、标签在下（bsTotalAmt 在前，bsTotalLab 在后）", /bsTotalAmt">¥10<\/span>.*bsTotalLab">总额<\/span>/.test(rx), rx);
ok("★ 交叉排除字段在同步包中", /stackExclude: state\.stackExclude\|\|\{\},/.test(html) && /data-bsexclude=/.test(html));

console.log("\n--- ⑦ 境外指数段在 A 股整体之前（2026-12-23）---");
ok("★ html1 先拼境外段，再拼 A 股段", /let html1 = "";[\s\S]{0,700}境外指数[\s\S]{0,600}A股指数/.test(html));
ok("★ A 股段有单独小标题", html.includes('sectionHead("A股指数"'));console.log(`\n${bad ? "✗" : "✓"} 共 ${pass + bad} 项，通过 ${pass}${bad ? `，不符合预期 ${bad}` : ""}`);
process.exit(bad ? 1 : 0);
