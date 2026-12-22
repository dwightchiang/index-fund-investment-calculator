// 指数设置里显示「预计拉取 / 实际拉到」；小设置按钮点了要看得见；本地一键启动
// 用户反馈（2026-12-21）：恒生科技那栏显示 12-17，不知道到底有没有跑；
//   ⚙ 有时候点了没反应；run_web.bat 报 --open 不认识。
const fs = require("fs");
const html = fs.readFileSync("index.html", "utf8");

let bad = 0, pass = 0;
const ok = (n, c, e) => { c ? pass++ : bad++;
  console.log(`${c ? "✓" : "✗"} ${n}` + (c || !e ? "" : `\n    ${e}`)); };
const eq = (n, g, w) => { const s = JSON.stringify(g) === JSON.stringify(w);
  s ? pass++ : bad++;
  console.log(`${s ? "✓" : "✗"} ${n}` + (s ? "" : `\n    got=${JSON.stringify(g)}\n    want=${JSON.stringify(w)}`)); };

function extractFn(src, name){
  const i = src.indexOf("function " + name + "(");
  if(i < 0) return null;
  const j = src.indexOf("{", i);
  let depth = 0, k = j;
  for(; k < src.length; k++){
    if(src[k] === "{") depth++;
    else if(src[k] === "}"){ depth--; if(depth === 0){ k++; break; } }
  }
  return src.slice(i, k);
}

console.log("--- ① 指数设置里能看到「预计 / 实际」---");
ok("★ 有 fetchInfoOf", html.includes("function fetchInfoOf("));
ok("★ ★ 面板里渲染了数据源 / 预计拉取 / 实际",
   /数据源：\$\{fi\.src\}[\s\S]{0,200}预计拉取：\$\{fi\.plan\}[\s\S]{0,300}数据日期/.test(html));
ok("★ 拉取计划与 workflow 一致（09:05 / 11:40）",
   (html.match(/09:05 \/ 11:40（北京时间）/g) || []).length >= 2);

const fiSrc = extractFn(html, "fetchInfoOf");
let fi = null;
try { fi = new Function("DANJUAN", "BFW", fiSrc + "\nreturn fetchInfoOf;")({}, {}); }
catch (e) { ok("★ 求值 fetchInfoOf", false, e.message); }
if (fi){
  const DANJUAN = { generated_at: "2026-12-21 09:06:11", items: { NDX: { date: "2026-12-18" } } };
  const BFW = { updated: "2026-12-21T09:07:00+08:00", items: { HSTECH: { date: "2026-12-18" } } };
  const f = new Function("DANJUAN", "BFW", fiSrc + "\nreturn fetchInfoOf;")(DANJUAN, BFW);
  const ndx = f("NDX");
  eq("★ 纳指100：数据源 + 数据日期", [ndx.src.includes("雪球"), ndx.date], [true, "2026-12-18"]);
  ok("★ 纳指100：显示抓取时间", /12-21 09:06/.test(ndx.at), ndx.at);
  const hk = f("HSTECH");
  eq("★ 恒生科技：数据源 + 数据日期", [hk.src.includes("baifenwei"), hk.date], [true, "2026-12-18"]);
  ok("★ 恒生科技：ISO 时间也格式化成 MM-DD HH:mm", /12-21 09:07/.test(hk.at), hk.at);
  eq("★ 老代码 HS2083 也认得", f("HS2083").src, hk.src);
  eq("★ 其它指数不显示（返回 null）", f("399997"), null);
  const empty = new Function("DANJUAN", "BFW", fiSrc + "\nreturn fetchInfoOf;")({}, {});
  eq("★ 没数据时不炸，日期为空", [empty("NDX").date, empty("NDX").at], ["", ""]);
}

console.log("\n--- ② ⚙ 点开后面板要看得见 ---");
ok("★ ★ 打开时滚到可见位置（原来在行下方，滚出屏幕就像没反应）",
   /if\(show\)\{[\s\S]{0,200}scrollIntoView\(\{block:"nearest", behavior:"smooth"\}\)/.test(html));
ok("★ 面板还没渲染出来时会重画再打开",
   /openPanels\.add\(id\);\s*render\(\);/.test(html));

console.log("\n--- ③ 本地一键启动（这次报的两个错）---");
const serve = fs.readFileSync("tools/serve.py", "utf8");
ok("★ ★ serve.py：拉分位时不再把自己的参数漏给 fetch_percentiles",
   /sys\.argv = \[str\(HERE \/ "fetch_percentiles\.py"\)\]/.test(serve));
ok("★ serve.py：跑完恢复 sys.argv", /finally:\s*\n\s*sys\.argv = old_argv/.test(serve));
const bat = fs.readFileSync("run_web.bat", "utf8");
ok("★ run_web.bat：ASCII 提示，不再有会让 cmd 拆错行的字符", /^[\x00-\x7F\r\n]*$/.test(bat));
ok("★ run_web.bat：仍然带 --open", bat.includes("python tools\\serve.py --open"));

console.log("\n--- ④ 恒生科技数据已刷新到上一交易日 ---");
const bfw = JSON.parse(fs.readFileSync("data/baifenwei.json", "utf8"));
const hs = (bfw.items || {}).HSTECH || {};
ok("★ HSTECH 有日期（YYYY-MM-DD）", /^\d{4}-\d{2}-\d{2}$/.test(String(hs.date)), String(hs.date));
const dj = JSON.parse(fs.readFileSync("data/danjuan.json", "utf8"));
const nd = (dj.items || {}).NDX || {};
ok("★ NDX 有日期（YYYY-MM-DD）", /^\d{4}-\d{2}-\d{2}$/.test(String(nd.date)), String(nd.date));
ok("★ 两个日期不早于最近已收盘交易日（-3 天容差，覆盖周末）",
   (() => {
     const t = new Date();
     const closed = new Date(t.getTime() - 3 * 86400e3).toISOString().slice(0, 10);
     return String(hs.date) >= closed && String(nd.date) >= closed;
   })(), `HS=${hs.date} NDX=${nd.date}`);

console.log("\n--- ⑤ 每次抓取都记下「时间 + 源站日期」---");
const fb = fs.readFileSync("tools/fetch_baifenwei.py", "utf8");
ok("★ 抓取后写 logs/fetch-baifenwei.jsonl", fb.includes("fetch-baifenwei.jsonl"));
ok("★ 记录里同时有 at 和 date", /_rec = \{"at": now_iso, "date": _now_date/.test(fb));
ok("★ 每次抓取都追加（校对那次也要记）", /with _hist\.open\("a"/.test(fb));
ok("★ 工作流会提交这份日志", fs.readFileSync(".github/workflows/update-baifenwei.yml", "utf8").includes("logs/fetch-baifenwei.jsonl"));
if (fs.existsSync("logs/fetch-baifenwei.jsonl")) {
  const lines = fs.readFileSync("logs/fetch-baifenwei.jsonl", "utf8").trim().split("\n");
  let last = null; try { last = JSON.parse(lines[lines.length - 1]); } catch (e) {}
  ok("★ 日志里最新一条有 时间 + 日期", !!(last && last.at && last.date && last.code === "HSTECH"), JSON.stringify(last));
  ok("★ 日志行数 >= 1", lines.length >= 1, "lines=" + lines.length);
}
const bfwNow = JSON.parse(fs.readFileSync("data/baifenwei.json", "utf8"));
ok("★ baifenwei.json 里也带 last_fetch（页面设置里能显示）",
   !!(bfwNow.last_fetch && bfwNow.last_fetch.at), JSON.stringify(bfwNow.last_fetch));

console.log("\n--- ⑥ ⚙ 展开/收起：本地开关 + 不被重绘吞掉 ---");
ok("★ 点击齿轮记录时间戳（renderSoon 500ms 内不重画）",
   /if\(g\) window\.__lastGearClick=Date\.now\(\);/.test(html)
   && /Date\.now\(\) - \(window\.__lastGearClick\|\|0\) < 500/.test(html));
ok("★ 切换后有 markGearUI 同步 aria-expanded", /markGearUI\(id, show\);/.test(html));
ok("★ 两个板块的齿轮按钮都带 aria-expanded",
   (html.match(/data-gear="\$\{it\.id\}"[^>]*aria-expanded=/g) || []).length >= 2);
ok("★ 打开面板仍会滚到可见位置", /scrollIntoView\(\{block:"nearest"/.test(html));
console.log("\n--- ⑦ 旧页面缓存提示（第二版：按构建指纹比，不再比长度）---");
ok("★ 有 BUILD_ID 构建指纹", /const BUILD_ID = "b\d+-\d+";/.test(html));
ok("★ ★ checkPageFreshness 拿线上 BUILD_ID 和本页比（不再比 outerHTML 长度）",
   /async function checkPageFreshness\(\)\{[\s\S]{0,900}BUILD_ID\\s\*=\\s\*/.test(html)
   && !/Math\.abs\(remote\.length - myLen\)/.test(html));
ok("★ 只有两边都有指纹且不同才提示",
   /if\(m && mine && m\[1\] !== mine\)/.test(html));
ok("★ 横幅文案带两个版本号", /当前页面版本 \$\{mine\}，线上已是 \$\{m\[1\]\}/.test(html));
ok("★ 页面加载后调用一次", /setTimeout\(\(\)=>\{ try\{ checkPageFreshness\(\); \}catch\(e\)\{\} \}, 1500\)/.test(html));
console.log(`\n${bad ? "✗" : "✓"} 共 ${pass + bad} 项，通过 ${pass}${bad ? `，不符合预期 ${bad}` : ""}`);
process.exit(bad ? 1 : 0);
