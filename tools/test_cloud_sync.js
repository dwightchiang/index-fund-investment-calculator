// 云端同步：上传前必须合并，且「哪些数据进了私有仓」要看得见
// 背景（2026-12-20 事故）：清缓存后本地是空的 + 刚填 token，
//   20 秒自动 push 把私有仓的 4 个顺序存档 / 自定义顺序 / 模式设置整份盖掉，
//   而且页面上完全看不出来有没有真的传上去。
const fs = require("fs");
const html = fs.readFileSync("index.html", "utf8");

let bad = 0, pass = 0;
const ok = (n, c, e) => { c ? pass++ : bad++;
  console.log(`${c ? "✓" : "✗"} ${n}` + (c || !e ? "" : `\n    ${e}`)); };
const eq = (n, g, w) => { const s = JSON.stringify(g) === JSON.stringify(w);
  s ? pass++ : bad++;
  console.log(`${s ? "✓" : "✗"} ${n}` + (s ? "" : `\n    got=${JSON.stringify(g)}\n    want=${JSON.stringify(w)}`)); };

/* 从 index.html 里把某个函数原样取出来（配平大括号），在 Node 里真跑一遍 */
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

console.log("--- ① cloudPush 上传前合并（这次事故的根因）---");
const pushStart = html.indexOf("async function cloudPush()");
const pushEnd = html.indexOf("async function cloudPull()", pushStart);
const push = pushStart >= 0 && pushEnd > pushStart ? html.slice(pushStart, pushEnd) : "";
ok("★ 找到 cloudPush", !!push);
ok("★ ★ 上传前把顺序存档并起来（本地空也盖不掉云端）",
   push.includes("mergeSnaps(state.orderSnaps, cur.content.orderSnaps)"), push.slice(0, 200));
ok("★ ★ 自定义顺序按 orderAt 比新旧，不拿旧的盖新的",
   /\(cur\.content\.orderAt\|\|0\)\s*>\s*\(state\.orderAt\|\|0\)/.test(push));
ok("★ ★ 设置只补本地没设过的键（applySettings onlyIfEmpty）",
   push.includes("applySettings(cur.content.settings, true)"));
ok("★ 合并结果先 save() 再上传（payload 取的就是合并后的 state）",
   /applySettings\(cur\.content\.settings, true\);[\s\S]{0,80}save\(\);[\s\S]{0,80}const payload = cloudPack\(\)/.test(push));

console.log("\n--- ② 最近 20 次私有仓备份（用户问「没做吗」的那个）---");
ok("★ 上限常量是 20", /const CLOUD_BK_MAX = 20;/.test(html));
ok("★ 读到云端就记一份备份", /cloudRemember\(j\.sha, content\)/.test(html));
ok("★ 超过 20 次丢最旧的", /slice\(-CLOUD_BK_MAX\)/.test(html));
ok("★ 有体积保险（localStorage 5MB 上限）", /2500000/.test(html));
ok("★ 回滚前必须确认（不会误点）", /function cloudRollback\(i\)\{[\s\S]{0,400}confirm\(/.test(html));
const bkFn = extractFn(html, "cloudRemember");
ok("★ cloudRemember 能取出来做单测", !!bkFn);

console.log("\n--- ③ 「本机 / 私有仓」对比面板 ---");
ok("★ 设置页有面板容器", html.includes('id="cloudPanel"'));
ok("★ 存档读的是 codes 字段（不是 order）",
   /snaps: \(p\.orderSnaps\|\|\[\]\)\.map\(s => \(\{ name: s\.name, n: n\(s\.codes\)/.test(html));
ok("★ 逐项列出：清单行数 / 有分位行数 / 自定义顺序 / 设置项",
   ["清单行数", "有分位行数", "自定义顺序", "设置项"].every(t => html.includes(`line("${t}"`)));
ok("★ 本机有、私有仓没有的存档会标「未上传」", html.includes('"未上传"'));
ok("★ 面板在初始化时渲染一次", /updateDdBtn\(\);[\s\S]{0,200}renderCloudPanel\(\);/.test(html));
ok("★ 上传/拉取成功后都会刷新面板",
   (html.match(/renderCloudPanel\(\)/g) || []).length >= 5);

console.log("\n--- ④ cloudStats 真跑一遍（数量对不对）---");
const statsFn = extractFn(html, "cloudStats");
ok("★ cloudStats 能取出来", !!statsFn);
let stats = null;
try { stats = new Function("return (" + statsFn + ")")(); } catch (e) { ok("★ 求值 cloudStats", false, e.message); }
if (stats){
  const payload = {
    updatedAt: 1797656350368, device: "测试机",
    rows: { l1: [{ code: "A" }, { code: "B" }], l2: [], l3: [{ code: "C" }] },
    items: { l1: { A: { min: 12.3 }, B: { min: "" }, C: { min: null } }, l2: {}, l3: {} },
    order: ["A", "B", "C"],
    orderSnaps: [{ name: "存档一", codes: ["A", "B"], at: 1 }, { name: "存档二", codes: ["C"], at: 2 }],
    settings: { jcAlgo: "pe", sort: "order" },
  };
  const s = stats(payload);
  eq("★ 行数 = rows 三段之和", s.rows, 3);
  eq("★ 有分位行数只数非空（null / \"\" 不算）", s.filled, 1);
  eq("★ 顺序项数", s.order, 3);
  eq("★ 存档名 + 条数（用 codes）", s.snaps.map(x => [x.name, x.n]), [["存档一", 2], ["存档二", 1]]);
  eq("★ 设置项数", s.settings.length, 2);
  eq("★ 空对象不炸", stats(null), null);
}

console.log(`\n${bad ? "✗" : "✓"} 共 ${pass + bad} 项，通过 ${pass}${bad ? `，不符合预期 ${bad}` : ""}`);
process.exit(bad ? 1 : 0);
