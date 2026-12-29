// 跨标签页防覆盖（2026-12-22）：旧标签的定时 save() 不能把新标签刚导入的分位盖回旧数据
const fs = require("fs");
const html = fs.readFileSync("index.html", "utf8");
let bad = 0, pass = 0;
const ok = (n, c, e) => { c ? pass++ : bad++;
  console.log(`${c ? "✓" : "✗"} ${n}` + (c || !e ? "" : `\n    ${e}`)); };

console.log("--- ① save() 检测别的标签改过 localStorage ---");
ok("★ 有 __lastSavedJSON 跟踪本标签最后一次写/读的数据",
   /let __lastSavedJSON = null;/.test(html));
ok("★ ★ 磁盘内容与本标签记录不一致时，采纳磁盘那份而不是写回旧 state",
   /if\(disk!==null && __lastSavedJSON!==null && disk!==__lastSavedJSON && json!==__lastSavedJSON\)\{[\s\S]{0,400}state = \(typeof migrate==="function"\) \? migrate\(other\) : other;/.test(html));
ok("★ 没变化不写（减少互相覆盖的机会）", /if\(json===disk\)\{ __lastSavedJSON = disk; return; \}/.test(html));
ok("★ 监听 storage 事件，别的标签保存后本标签跟着刷新",
   /window\.addEventListener\("storage", \(ev\)=>\{[\s\S]{0,200}ev\.key!==KEY/.test(html));
ok("★ 初始化时记下 localStorage 当前内容", /__lastSavedJSON = localStorage\.getItem\(KEY\)/.test(html));

console.log("--- ② 今天的导入为什么可能丢（注释里写清）---");
ok("★ 注释说明「多标签页旧 state 覆盖 localStorage」这个根因",
   html.includes("跨标签页防覆盖") && html.includes("旧 state 盖掉"));

console.log("--- ③ HSTECH 分位只认 baifenwei 的 PE/PB/PS 最低 ---");
ok("★ 恒生科技设置面板文案写明以 baifenwei 为准、取三者最低、雪球暂不显示（2026-12-22 移入指数设置）",
   html.includes("恒生科技分位口径：以 <b>baifenwei</b> 为准") && html.includes("雪球（蛋卷）的恒生科技分位暂不显示（代码保留）"));
ok("★ 口径切换按钮已移除（恒生科技固定 baifenwei 三项最低）", !html.includes('id="pctModeDanjuan"') && !html.includes('id="pctModeAll"'));
const py = fs.readFileSync("tools/fetch_baifenwei.py", "utf8");
ok("★ 抓取脚本：DJ_OVERRIDE_ENABLED = False（雪球代码保留但不生效）",
   /DJ_OVERRIDE_ENABLED = False/.test(py) && /def fetch_danjuan\(/.test(py));
ok("★ 抓取结果 date_from 不再是 danjuan，pct_mode=all",
   (() => { const d = JSON.parse(fs.readFileSync("data/baifenwei.json", "utf8"));
            const it = d.items.HSTECH;
            return it.pct_mode === "all" && it.date_from !== "danjuan"
                && it.min_pct === Math.min(it.pe_pct, it.pb_pct, it.ps_pct); })());

console.log("\n--- ④ 排序/下拉一致性（2026-12-22 盘中排序变自定义）---");
ok("★ 采纳别的标签页状态时保留自己的排序偏好（keepSort）",
   (html.match(/const keepSort = state\.sort/g) || []).length >= 2);
ok("★ 每次 render 都调用 updateFilters1()（同步排序按钮/筛选状态）",
   /renderSec1\(\); renderSec2\(\); if\(SHOW_MON\) renderMon\(\); renderTotals\(\);[\s\S]{0,500}updateFilters1\(\)/.test(html));
ok("★ 行情刷新/定时器不调用 forceCustomOrder（只有手动调序/拖动才切回自定义顺序）",
   (html.match(/forceCustomOrder\(\)/g) || []).length === 3);
console.log("\n--- ⑤ 列头点击排序（2026-12-22 用户建议）---");
ok("★ 列表有可点击列头：名称 / 分位 / 涨跌幅 / 定投金额",
   ["name","pctile","pct","amt"].every(c => html.includes(`colBtn("${c}"`)));
ok("★ ★ 同一列升/降循环（第三次回到小到大，第四次大到小；sortByColumn）",
   (() => { const m = html.match(/function sortByColumn\(col\)\{[\s\S]*?\n\}/); return !!m && /sortDir = \(sortDir === 1\) \? -1 : 1;/.test(m[0]) && !/state\.sort = "order"/.test(m[0]); })());
ok("★ ★ 默认自定义排序，刷新页面回自定义（启动强制 state.sort=\"order\"）",
   /state\.sort="order"; sortDir=1;/.test(html.replace(/\r/g,"")));
ok("★ 排序只改显示顺序 viewOrder，不改 state.order", /function viewOrder\(\)\{[\s\S]{0,200}ensureOrder\(\);/.test(html));
console.log("\n--- ⑥ 取消排序按钮代替下拉（2026-12-22）---");
ok("★ 页面上有「取消排序」按钮", html.includes('id="btnCancelSort"') && html.includes("取消排序"));
ok("★ ★ 原来的排序下拉已移除", !html.includes('id="sortSel"'));
ok("★ ★ 点「取消排序」→ state.sort=order 且 sortDir=1", /btnCancelSort"\)\.onclick = \(\)=>\{ state\.sort="order"; sortDir=1; save\(\); render\(\); \};/.test(html));
ok("★ 排序中按钮显示、不排序时隐藏（且始终占位，吸顶条高度恒定，不遮挡列头）",
   /const sorting = \(state\.sort\|\|"order"\)!=="order";[\s\S]{0,600}cs\.style\.visibility = sorting \? "" : "hidden"[\s\S]{0,150}cs\.style\.pointerEvents = sorting \? "" : "none"/.test(html));
console.log("\n--- ⑦ 列头排序卡死修复（2026-12-29）---");
ok("★ 指针按下列表外位置时先把焦点中的列表 select 失焦（否则 render 的 select 保护会无限推迟排序重绘）",
   /addEventListener\("pointerdown", e=>\{[\s\S]{0,400}tagName==="SELECT"[\s\S]{0,300}ae\.blur\(\)/.test(html));
ok("★ 点列头时清掉残留选区（选区保护同样会无限推迟重绘）",
   /closest\(\"\[data-sortcol\]\"\)[\s\S]{0,200}removeAllRanges\(\)/.test(html));
console.log(`\n${bad ? "✗" : "✓"} 共 ${pass + bad} 项，通过 ${pass}${bad ? `，不符合预期 ${bad}` : ""}`);
process.exit(bad ? 1 : 0);
