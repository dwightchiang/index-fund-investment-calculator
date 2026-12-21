// 云端同步：上传前合并、冲突判定、状态栏提示、只看内容变化才同步
//
// 事故（2026-12-20）：清缓存后本地为空 + 刚填 token，20 秒自动 push
//   把私有仓的 4 个顺序存档 / 自定义顺序 / 模式设置整份盖掉，页面上看不出来。
// 用户定的规则：
//   · 用户的删减、顺序调整不算冲突，按最新日期为准；
//   · 内容新增就合并；
//   · 判断不出是不是有意操作（= 一侧少了东西又没有删除留痕）才判冲突，等人选；
//   · 数据没变动就不要同步。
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
   push.includes("mergeSnaps(state.orderSnaps, cur.content.orderSnaps)"));
ok("★ ★ 自定义顺序按 orderAt 比新旧", /\(cur\.content\.orderAt\|\|0\)\s*>\s*\(state\.orderAt\|\|0\)/.test(push));
ok("★ ★ 设置只补本地没设过的键", push.includes("applySettings(cur.content.settings, true)"));

console.log("\n--- ② 只有内容变了才上传 ---");
ok("★ 有内容指纹 cloudHash", /function cloudHash\(p\)\{/.test(html));
ok("★ ★ scheduleCloudPush 先比指纹，一样就不排期",
   /function scheduleCloudPush\(\)\{[\s\S]{0,1200}pushHash[\s\S]{0,200}if\(!changed\) return;/.test(html));
ok("★ 上传成功后记下 pushHash", /pushHash:cloudHash\(payload\)/.test(html));
ok("★ 本地数据真变过才更新 dirtyAt", /state\.dirtyAt = Date\.now\(\)/.test(html));

console.log("\n--- ③ 最近 20 次私有仓备份 ---");
ok("★ 上限常量是 20", /const CLOUD_BK_MAX = 20;/.test(html));
ok("★ 读到云端就记一份备份", /cloudRemember\(j\.sha, content\)/.test(html));
ok("★ 超过 20 次丢最旧的", /slice\(-CLOUD_BK_MAX\)/.test(html));
ok("★ 有体积保险（localStorage 5MB 上限）", /2500000/.test(html));
ok("★ 回滚前必须确认", /function cloudRollback\(i\)\{[\s\S]{0,500}confirm\(/.test(html));

console.log("\n--- ④ 「本机 / 私有仓」对比面板 ---");
ok("★ 设置页有面板容器", html.includes('id="cloudPanel"'));
ok("★ 存档读的是 codes 字段", /snaps: \(p\.orderSnaps\|\|\[\]\)\.map\(s => \(\{ name: s\.name, n: n\(s\.codes\)/.test(html));
ok("★ 逐项列出：清单行数 / 有分位行数 / 自定义顺序 / 设置项",
   ["清单行数", "有分位行数", "自定义顺序", "设置项"].every(t => html.includes(`line("${t}"`)));
ok("★ 本机有、私有仓没有的存档标「未上传」", html.includes('"未上传"'));

console.log("\n--- ⑤ cloudStats 真跑一遍 ---");
const statsFn = extractFn(html, "cloudStats");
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
  eq("★ 有分位行数只数非空", s.filled, 1);
  eq("★ 顺序项数", s.order, 3);
  eq("★ 存档名 + 条数（用 codes）", s.snaps.map(x => [x.name, x.n]), [["存档一", 2], ["存档二", 1]]);
  eq("★ 空对象不炸", stats(null), null);
}

console.log("\n--- ⑥ cloudDiff：解释得通就不冲突，解释不通才拦 ---");
let diff = null;
try {
  const src = extractFn(html, "cloudStats") + "\n" + extractFn(html, "cloudDiff");
  diff = new Function(src + "\nreturn cloudDiff;")();
} catch (e) { ok("★ 求值 cloudDiff", false, e.message); }
if (diff){
  /* 一份「像云端文件」的 payload：updatedAt 是上传时间，dirtyAt 只在本地有 */
  const P = over => Object.assign({
    updatedAt: 1500, dirtyAt: 2000,
    rows: { l1: [{ code: "A", at: 10 }, { code: "B", at: 10 }], l2: [], l3: [] },
    items: { l1: { A: { min: "" }, B: { min: "" } }, l2: {}, l3: {} },
    order: ["A", "B"], orderAt: 10,
    orderSnaps: [], snapGone: {}, trash: [], trashGone: {}, settings: {},
  }, over);

  // 1) 事故场景：私有仓 4 条存档，本机只有 1 条（本机更新、且没有删除记录）
  const d1 = diff(
    P({ orderSnaps: [{ name: "一", codes: ["A"], at: 900 }] }),
    P({ updatedAt: 1500, orderSnaps: [
      { name: "一", codes: ["A"], at: 500 }, { name: "二", codes: ["A"], at: 500 },
      { name: "三", codes: ["A"], at: 500 }, { name: "四", codes: ["A"], at: 500 }] }));
  ok("★ ★ 本机少了 3 条存档且没有删除记录 → 严重冲突",
     d1.severe.some(x => x.kind === "snaps"), JSON.stringify(d1.severe));
  ok("★ 冲突文字点名是哪几条", d1.severe.some(x => x.text.includes("二") && x.text.includes("四")));

  // 2) 用户自己删掉的存档（有 snapGone 留痕）→ 不算冲突
  const d2 = diff(
    P({ orderSnaps: [{ name: "一", codes: ["A"], at: 900 }], snapGone: { 二: 1800, 三: 1800, 四: 1800 } }),
    P({ orderSnaps: [{ name: "一", codes: ["A"], at: 500 }, { name: "二", codes: ["A"], at: 500 },
                     { name: "三", codes: ["A"], at: 500 }, { name: "四", codes: ["A"], at: 500 }] }));
  eq("★ ★ 有删除留痕 → 不冲突（合并即可）", d2.severe.length, 0);

  // 3) 本机新增一条存档（时间比云端上传时间新）→ 合并
  const d3 = diff(
    P({ orderSnaps: [{ name: "一", codes: ["A"], at: 500 }, { name: "新", codes: ["A"], at: 1800 }] }),
    P({ orderSnaps: [{ name: "一", codes: ["A"], at: 500 }] }));
  eq("★ ★ 本机新增 → 不冲突", d3.severe.length, 0);

  // 4) 本机清了缓存：清单比云端少、又没有删除记录
  const d4 = diff(
    P({ rows: { l1: [{ code: "A", at: 10 }], l2: [], l3: [] } }),
    P({}));
  ok("★ ★ 本机凭空少了指数 → 严重冲突（疑似清缓存/恢复默认）",
     d4.severe.some(x => x.kind === "rows"), JSON.stringify(d4.severe));

  // 5) 本机确实删了某个指数（进回收站）→ 不算冲突
  const d5 = diff(
    P({ rows: { l1: [{ code: "A", at: 10 }], l2: [], l3: [] }, trash: [{ code: "B", delAt: 1800 }] }),
    P({}));
  eq("★ ★ 有回收站记录 → 不冲突", d5.severe.length, 0);

  // 6) 顺序/分位不同 → 只提示
  const d6 = diff(P({ order: ["B", "A"], orderCodes: ["B", "A"], dirtyAt: 2000 }), P({}));
  eq("★ 只是顺序不同 → 不冲突", d6.severe.length, 0);
  ok("★ 但会提示自动合并", d6.soft.some(x => x.kind === "order"));

  eq("★ 完全一致 → 无冲突无提示", [diff(P({}), P({})).severe.length, diff(P({}), P({})).soft.length], [0, 0]);
}

console.log("\n--- ⑦ 冲突时必须停下来等人工选 + 状态栏提示 ---");
ok("★ 上传/拉取前都先比差异",
   (html.match(/cloudDiff\(cloudLocalPayload\(\), cur\.content\)/g) || []).length >= 2);
ok("★ 有严重差异 → 暂停上传", /if\(diff\.severe\.length\)\{[\s\S]{0,260}已暂停上传/.test(html));
ok("★ 有严重差异 → 暂停拉取", /if\(diff\.severe\.length\)\{[\s\S]{0,260}已暂停拉取/.test(html));
ok("★ 有冲突时 scheduleCloudPush 不再定时上传",
   /function scheduleCloudPush\(\)\{[\s\S]{0,500}state\.cloudConflict[\s\S]{0,240}return;/.test(html));
ok("★ ★ 状态栏有显眼的冲突横幅", html.includes('id="syncBanner"'));
ok("★ 横幅内容包含冲突原因 + 点击去处理",
   /⚠️ 同步冲突：[\s\S]{0,120}（点这里处理）/.test(html));
ok("★ 同步失败也会挂在横幅上", /⚠️ 云端同步失败/.test(html));
ok("★ 三种处理方式：用本机 / 用私有仓 / 合并",
   ["cloudConflictUseLocal", "cloudConflictUseCloud", "cloudConflictMerge"].every(n => html.includes(`function ${n}(`)));
ok("★ 「用私有仓覆盖本机」是真替换（先按云端清单裁掉本机多出来的行）",
   /function cloudConflictUseCloud\(skipConfirm\)\{[\s\S]{0,1400}state\.list1 = state\.list1\.filter/.test(html));
ok("★ 「用本机覆盖私有仓」给云端多出来的行写删除标记",
   /function cloudConflictUseLocal\(\)\{[\s\S]{0,700}addTrash\("l1"/.test(html));

console.log("\n--- ⑧ 顺序存档界面：同步状态 + 指数一致性（主语统一）---");
ok("★ 每条存档标「已同步 / 仅本机·未上传」",
   html.includes("仅本机·未上传") && html.includes("✓ 已同步"));
ok("★ ★ 主语是「这份存档」：存档比清单少 N 个、多 M 个",
   /存档比清单少 \$\{extra\.length\} 个、多 \$\{miss\.length\} 个/.test(html));
ok("★ 应用存档前说明「跳过 / 保持原位」",
   html.includes("应用时会跳过") && html.includes("会保持现在的位置"));
ok("★ 私有仓里多出来的存档也会列出来", html.includes("本机没有的存档"));
ok("★ 删除存档会留痕（snapGone），下次同步不会被当成数据丢失",
   /state\.snapGone\[s\.name\] = Date\.now\(\)/.test(html));

console.log("\n--- ⑨ 不会拿旧数据/空数据覆盖云端 ---");
ok("★ cloudPull 会返回成功/失败",
   /async function cloudPull\(\)\{\s*if\(!cloudToken\(\) \|\| applyingRemote\) return false;/.test(html)
   && /云端拉取失败：[\s\S]{0,160}return false;/.test(html)
   && /else cloudSetStatus\(\);\s*return true;/.test(html));
ok("★ ★ 「立即同步」拉取失败就跳过上传",
   /if\(!okPull\)\{[\s\S]{0,400}已跳过上传/.test(html));
ok("★ ★ 三个手动操作按钮常驻（不只在冲突时出现）",
   /手动操作（会改数据，都会二次确认）[\s\S]{0,900}cloudConflictMerge\(\)/.test(html));
ok("★ 本机像是空的 →「用私有仓覆盖本机」标（推荐）",
   html.includes('用私有仓覆盖本机${cf && cloudLocalLooksFresh()'));
ok("★ 重新填 token 后主动提示用私有仓恢复",
   /本机数据看起来是空的[\s\S]{0,260}cloudConflictUseCloud\(true\)/.test(html));

console.log("\n--- ⑩ 删除标记（del:1）不算清单里的指数（否则覆盖本机后冲突永远消不掉）---");
if (stats){
  const withTombs = {
    updatedAt: 1, device: "t",
    rows: { l1: [{ code: "A", at: 1, name: "甲" }, { code: "B", at: 1, del: 1, delAt: 2 }, { code: "C", at: 1, del: 1, delAt: 3 }],
            l2: [], l3: [] },
    items: { l1: { A: { min: "12" }, B: { min: "5" } }, l2: {}, l3: {} },
    order: ["A"],
    orderSnaps: [], settings: {},
  };
  const s2 = stats(withTombs);
  eq("★ 清单代码不含 tombstone", s2.codes, ["A"]);
  eq("★ 行数不含 tombstone", s2.rows, 1);
  eq("★ 有分位行数也只数活着的行", s2.filled, 1);
  const noRows = stats({ items: { l1: { A: { min: "1" }, B: { min: "" } } }, orderSnaps: [] });
  eq("★ 没有 rows 时退回按 items 数（老数据不炸）", [noRows.rows, noRows.filled], [0, 1]);
}

console.log("\n--- ⑪ 本地一键启动不在 bat 里拉分位 ---");
const bat = fs.readFileSync("run_web.bat", "utf8");
ok("★ bat 带 --no-fetch（分位拉取代码保留在 serve.py 里，只是不放进 bat）", bat.includes("--no-fetch"));
ok("★ serve.py 仍保留 refresh 代码", fs.readFileSync("tools/serve.py", "utf8").includes("def refresh("));
console.log(`\n${bad ? "✗" : "✓"} 共 ${pass + bad} 项，通过 ${pass}${bad ? `，不符合预期 ${bad}` : ""}`);
process.exit(bad ? 1 : 0);
