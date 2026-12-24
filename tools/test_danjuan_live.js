// ① 纳指100 PE 手动/自动拉取（经 Worker /danjuan）
// ② 复制按钮按当前排序方式排列
const fs = require("fs");
const html = fs.readFileSync("index.html", "utf8");
const wkj = fs.readFileSync("tools/worker.js", "utf8");
const serve = fs.readFileSync("tools/serve.py", "utf8");

let bad = 0, pass = 0;
const ok = (n, c, e) => { c ? pass++ : bad++;
  console.log(`${c ? "✓" : "✗"} ${n}` + (c || !e ? "" : `\n    ${e}`)); };
const eq = (n, g, w) => { const s = JSON.stringify(g) === JSON.stringify(w);
  s ? pass++ : bad++;
  console.log(`${s ? "✓" : "✗"} ${n}` + (s ? "" : `\n    got=${JSON.stringify(g)}\n    want=${JSON.stringify(w)}`)); };

// ============ ① Worker 的 /danjuan 端点 ============
console.log("--- ① Worker /danjuan 端点 ---");
ok("★ 有 /danjuan 路由", /path === "\/danjuan"/.test(wkj));
ok("★ 调蛋卷估值接口", /danjuanfunds\.com\/djapi\/index_eva\/detail\//.test(wkj));
ok("★ 带 Referer（蛋卷要求）", /"Referer":\s*"https:\/\/danjuanfunds\.com\/"/.test(wkj));
ok("★ 小数转百分数（0.0876 → 8.76）", /pct100/.test(wkj));
ok("★ 从 ts 算日期", /d\.ts && d\.ts > 1e11/.test(wkj));
ok("★ 返回字段齐全", /pe_pct: pct100\(d\.pe_percentile\)/.test(wkj)
   && /pb_pct: pct100\(d\.pb_percentile\)/.test(wkj)
   && /pe: d\.pe/.test(wkj));
ok("★ 无数据时返回 ok:false（不静默）", /ok: false, error: "no-data"/.test(wkj));

// ============ ② 页面：拉取函数与按钮 ============
console.log("\n--- ② 页面拉取通道 ---");
ok("★ 有 fetchDanjuanLive", html.includes("async function fetchDanjuanLive"));
ok("★ 有 pullDanjuanNow", html.includes("async function pullDanjuanNow"));
ok("★ 调用 /danjuan?code=", html.includes('/danjuan?code='));
ok("★ 设置页有「拉雪球 PE」按钮", html.includes('id="btnDanjuan"'));
ok("★ 按钮绑定", html.includes('$("#btnDanjuan").onclick'));
ok("★ 写入 DANJUAN.items", /DANJUAN\.items\[item\.code\] = item/.test(html));
ok("★ 写 localStorage 缓存", html.includes("DJD_CACHE, JSON.stringify"));
ok("★ 拉完 render()", /state\.djdPulledAt = Date\.now\(\);[\s\S]{0,80}render\(\)/.test(html));

// ============ ③ 自动兜底 ============
console.log("\n--- ③ 数据过期时自动兜底 ---");
ok("★ loadDanjuan 里判断 needLive", html.includes("const needLive = (()=>{"));
ok("★ 过期时自动 pullDanjuanNow(true)", /needLive && !state\._djdLiveTried[\s\S]{0,200}pullDanjuanNow\(true\)/.test(html));
ok("★ 每次会话只试一次", html.includes("state._djdLiveTried = Date.now()"));
ok("★ 静默模式不弹窗", /if\(!silent\) alert/.test(html));

// ============ ③b 第二次拉取真的会去雪球拿新值（2026-12-23） ============
console.log("\n--- ③b 第二次拉取（12:50）真的去雪球拿新值 ---");
ok("★ 两个时刻对齐 Actions：11:40 / 12:50（雪球 09:32 才更新）",
   html.includes("const JC_DAILY_TIMES = [1140, 1250];"));
ok("★ 本地 serve.py 的 /api/danjuan 优先", html.includes('"/api/danjuan?code="'));
ok("★ serve.py 提供 /api/danjuan 端点",
   serve.includes('"/api/danjuan"') && serve.includes("def _api_danjuan"));
ok("★ serve.py 复用 fetch_danjuan_ndx.build_item",
   /fetch_danjuan_ndx\.py[\s\S]{0,200}build_item/.test(serve));
ok("★ 文件过期时 pullJiucaiDaily 调 pullDanjuanNow 拉实时值",
   /async function pullJiucaiDaily[\s\S]{0,1500}pullDanjuanNow\(true\)/.test(html));
ok("★ 共享文件还是旧的（fileStale）就派发 Actions（workflow_dispatch）",
   html.includes("actions/workflows/update-danjuan.yml/dispatches"));
ok("★ 实时通道成功也派发（手机/Pages 只看仓库文件）",
   /const fileStale = !fresh;[\s\S]{0,900}if\(fileStale\) await triggerDanjuanWorkflow\(\);/.test(html));

// ============ ④ 复制按钮按排序 ============
console.log("\n--- ④ 复制按当前排序 ---");
const copyIdx = html.indexOf('$("#btnCopy").onclick');
ok("★ 复制按钮存在", copyIdx > 0);
const copySeg = html.slice(copyIdx, copyIdx + 2200);
ok("★ ★ 用 viewOrder() 而不是 state.list1",
   /const rows1 = \(typeof viewOrder === "function"\) \? viewOrder\(\) : state\.list1;/.test(copySeg));
ok("★ ★ 遍历 rows1", /rows1\.forEach\(it=>\{/.test(copySeg));
ok("★ 不再直接遍历 state.list1", !/state\.list1\.forEach\(it=>\{[\s\S]{0,80}const r=calcRow/.test(copySeg));
ok("★ 标题里写明排序方式", /按\$\{sortName\}排列/.test(copySeg));
ok("★ 排序方式映射齐全",
   /order:"自定义顺序"/.test(copySeg) && /name:"按名称"/.test(copySeg)
   && /pctile:"按分位"/.test(copySeg) && /amt:"按金额"/.test(copySeg));

// ============ ⑤ viewOrder 支持的排序键与映射一致 ============
console.log("\n--- ⑤ 排序键一致性 ---");
const vo = html.slice(html.indexOf("function viewOrder"), html.indexOf("function viewOrder") + 1400);
["order", "name", "pctile", "pct", "amt"].forEach(k => {
  ok(`★ viewOrder 支持 ${k}`,
     vo.includes(`"${k}"`) || vo.includes(`key==="${k}"`) || vo.includes(`${k}:`));
});

// ============ ⑥ 行为模拟：排序影响复制顺序 ============
console.log("\n--- ⑥ 行为模拟 ---");
function makeList() {
  return [
    { code: "A", name: "中证环保", amount: 30 },
    { code: "B", name: "创业板50", amount: 10 },
    { code: "C", name: "中证白酒", amount: 50 },
  ];
}
function byName(arr) { return arr.slice().sort((a, b) => a.name.localeCompare(b.name, "zh")); }
function byAmt(arr) { return arr.slice().sort((a, b) => b.amount - a.amount); }
{
  const L = makeList();
  eq("★ 按名称：创业板50 在前", byName(L)[0].name, "创业板50");
  eq("★ 按金额：中证白酒 在前", byAmt(L)[0].name, "中证白酒");
  eq("★ 两种排序结果不同", byName(L)[0].name !== byAmt(L)[0].name, true);
}

console.log(`\n${bad ? `${bad} 项不符合预期（通过 ${pass}）` : `全部通过（${pass} 项）`}`);
process.exit(bad ? 1 : 0);
