// 设置项的保存与恢复（用户 2026-12-18）
//   「有没有机制保存当前的顺序、设置？浏览器缓存清空了就没法使用吗？」
const fs = require("fs");
const html = fs.readFileSync("index.html", "utf8");

let bad = 0, pass = 0;
const ok = (n, c, e) => { c ? pass++ : bad++;
  console.log(`${c ? "✓" : "✗"} ${n}` + (c || !e ? "" : `\n    ${e}`)); };
const eq = (n, g, w) => { const s = JSON.stringify(g) === JSON.stringify(w);
  s ? pass++ : bad++;
  console.log(`${s ? "✓" : "✗"} ${n}` + (s ? "" : `\n    got=${JSON.stringify(g)}\n    want=${JSON.stringify(w)}`)); };

function sliceFn(from) {
  const i = html.indexOf(from);
  if (i < 0) throw new Error("找不到 " + from);
  const rest = html.slice(i + from.length);
  const m = /\nfunction [A-Za-z_$]/.exec(rest);
  return html.slice(i, m ? i + from.length + m.index : html.length);
}

// ============ ① 打包/恢复函数 ============
console.log("--- ① packSettings / applySettings ---");
ok("★ 有 packSettings", html.includes("function packSettings"));
ok("★ 有 applySettings", html.includes("function applySettings"));

const SRC = [
  html.slice(html.indexOf("const SETTING_KEYS_STR"), html.indexOf("function cloudPack()")),
].join("\n");
const M = new Function("state", SRC + "\nreturn { packSettings, applySettings, SETTING_KEYS_STR, SETTING_KEYS_BOOL };");

// ============ ② 打包：只收有值的 ============
console.log("\n--- ② packSettings ---");
{
  const st = { dcaMode:"fallback", pctMode:"all", jcAlgo:"pct", sort:"amt",
               ocrEngine:"tencent", ocrRegion:"ap-shanghai", proxy:"https://x.workers.dev",
               pctUrl:"", ahOn:true, yw:false };
  const m = M(st);
  const p = m.packSettings();
  eq("★ 严格/兜底被收进", p.dcaMode, "fallback");
  eq("★ 分位口径被收进", p.pctMode, "all");
  eq("★ 算法被收进", p.jcAlgo, "pct");
  eq("★ 排序偏好被收进", p.sort, "amt");
  eq("★ OCR 引擎被收进", p.ocrEngine, "tencent");
  eq("★ OCR 节点被收进", p.ocrRegion, "ap-shanghai");
  eq("★ 代理地址被收进", p.proxy, "https://x.workers.dev");
  eq("★ 空值不收（pctUrl 是空串）", p.pctUrl, undefined);
  eq("★ 布尔开关（ahOn=true）", p.ahOn, true);
  eq("★ 布尔开关（yw=false 也要保留）", p.yw, false);
}

// ============ ③ 恢复：清缓存后（本地全空）→ 全部恢复 ============
console.log("\n--- ③ 清缓存后恢复（本地空 → 用云端）---");
{
  const local = {};                      // 清缓存后的新用户
  const m = M(local);
  const n = m.applySettings({ dcaMode:"fallback", pctMode:"all", jcAlgo:"pct",
                              ocrEngine:"tencent", ocrRegion:"ap-shanghai",
                              proxy:"https://x", ahOn:true, yw:false }, true);
  eq("★ 恢复了 8 项", n, 8);
  eq("★ dcaMode", local.dcaMode, "fallback");
  eq("★ pctMode", local.pctMode, "all");
  eq("★ jcAlgo", local.jcAlgo, "pct");
  eq("★ ocrEngine", local.ocrEngine, "tencent");
  eq("★ ahOn", local.ahOn, true);
}

// ============ ④ 不覆盖本地已有的设置 ============
console.log("\n--- ④ 本地有值 → 不被云端覆盖 ---");
{
  const local = { dcaMode:"strict", pctMode:"danjuan" };
  const m = M(local);
  const n = m.applySettings({ dcaMode:"fallback", pctMode:"all", ocrEngine:"tencent" }, true);
  eq("★ 只补了本地没有的 1 项", n, 1);
  eq("★ dcaMode 保持本地 strict", local.dcaMode, "strict");
  eq("★ pctMode 保持本地 danjuan", local.pctMode, "danjuan");
  eq("★ ocrEngine 被补上", local.ocrEngine, "tencent");
}

// ============ ⑤ 同步码是主动导入 → 全量覆盖 ============
console.log("\n--- ⑤ 同步码导入（onlyIfEmpty=false）---");
{
  const local = { dcaMode:"strict" };
  const m = M(local);
  const n = m.applySettings({ dcaMode:"fallback", pctMode:"all" }, false);
  eq("★ 全量覆盖 2 项", n, 2);
  eq("★ dcaMode 被覆盖为 fallback", local.dcaMode, "fallback");
}

// ============ ⑥ 云端存档带 settings ============
console.log("\n--- ⑥ 云端打包/合并 ---");
{
  const CP = sliceFn("function cloudPack");
  ok("★ cloudPack 输出 settings", /settings:\s*packSettings\(\)/.test(CP));
  const CM = sliceFn("function cloudMerge");
  ok("★ cloudMerge 调 applySettings", /applySettings\(remote\.settings,\s*true\)/.test(CM));
  ok("★ 恢复后计入 applied（会触发 save）", /if\(sn\) applied \+= sn/.test(CM));
}

// ============ ⑦ 同步码 v3 ============
console.log("\n--- ⑦ 同步码 v3 ---");
{
  const PS = sliceFn("function packState");
  ok("★ 版本升到 v3", /v:3/.test(PS));
  ok("★ 行内带 peManual（手填 PE）", /x\.peManual\?\?""/.test(PS));
  ok("★ 行内带 peFutPick（期货口径）", /x\.peFutPick\?\?""/.test(PS));
  ok("★ 行内带 ahPick（盘后源）", /x\.ahPick\?\?""/.test(PS));
  ok("★ 带全局设置 o.st", /o\.st\s*=\s*st/.test(PS));
  const US = sliceFn("function unpackState");
  ok("★ unpack 读 v3 行内字段", /if\(v>=3\)/.test(US) && /x\.peManual=a\[10\]/.test(US));
  ok("★ unpack 读全局设置 _settings", /st\._settings=o\.st/.test(US));
  const AS = sliceFn("function applySync");
  ok("★ applySync 应用 _settings", /applySettings\(state\._settings,\s*false\)/.test(AS));
  ok("★ applySync 清掉临时字段", /delete state\._settings/.test(AS));
}

// ============ ⑧ 界面说明 ============
console.log("\n--- ⑧ 界面提示 ---");
ok("★ 设置页写明「清缓存后重新粘贴 token」",
   html.includes("清除浏览器缓存后，本地存的 token 会丢"));
ok("★ 说明里提到「各项设置」也会恢复", html.includes("各项设置"));

console.log(`\n${bad ? `${bad} 项不符合预期（通过 ${pass}）` : `全部通过（${pass} 项）`}`);
process.exit(bad ? 1 : 0);
