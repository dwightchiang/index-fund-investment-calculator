// 数据仓库私有化（用户 2026-12-19 选的方案 B）
//   「建一个 private 仓库，数据推到一个私有仓，代码仓保持公开」
const fs = require("fs");
const html = fs.readFileSync("index.html", "utf8");

let bad = 0, pass = 0;
const ok = (n, c, e) => { c ? pass++ : bad++;
  console.log(`${c ? "✓" : "✗"} ${n}` + (c || !e ? "" : `\n    ${e}`)); };

function sliceFn(from) {
  const i = html.indexOf(from);
  if (i < 0) throw new Error("找不到 " + from);
  const rest = html.slice(i + from.length);
  const m = /\nfunction [A-Za-z_$]/.exec(rest);
  return html.slice(i, m ? i + from.length + m.index : html.length);
}

// ============ ① 默认指向私有仓 ============
console.log("--- ① 数据仓指向 ---");
ok("★ 有 DEFAULT_DATA_REPO 常量", html.includes("const DEFAULT_DATA_REPO"));
ok("★ 默认是私有仓 index-fund-data-sync",
   /DEFAULT_DATA_REPO = "dwightchiang\/index-fund-data-sync"/.test(html));

const CR = sliceFn("function cloudRepo()");
ok("★ cloudRepo 支持 state.dataRepo", /state\.dataRepo/.test(CR));
ok("★ 校验「用户名/仓库名」格式", /\^\[\\w\.-\]\+\\\/\[\\w\.-\]\+\$/.test(CR));
ok("★ 未配置时用 DEFAULT_DATA_REPO", /if\(DEFAULT_DATA_REPO\) return DEFAULT_DATA_REPO/.test(CR));

// 行为模拟
function mkCloudRepo(dataRepo, hostname, pathname, haveDefault) {
  const custom = String(dataRepo || "").trim();
  if (/^[\w.-]+\/[\w.-]+$/.test(custom)) return custom;
  if (haveDefault) return "dwightchiang/index-fund-data-sync";
  const m = String(hostname || "").match(/^([^.]+)\.github\.io$/);
  if (m) {
    const seg = String(pathname || "").split("/").filter(Boolean);
    return seg.length ? m[1] + "/" + seg[0] : m[1] + "/" + m[1] + ".github.io";
  }
  return "dwightchiang/index-fund-investment-calculator";
}
const eq2 = (n, g, w) => { const s = g === w; s ? pass++ : bad++;
  console.log(`${s ? "✓" : "✗"} ${n}` + (s ? "" : `\n    got=${g}\n    want=${w}`)); };
eq2("★ 用户配置了 → 用配置的",
    mkCloudRepo("dwightchiang/my-data", "x.github.io", "/x/", true), "dwightchiang/my-data");
eq2("★ 没配置 → 用默认私有仓",
    mkCloudRepo("", "dwightchiang.github.io", "/index-fund-investment-calculator/", true),
    "dwightchiang/index-fund-data-sync");
eq2("★ 非法格式被忽略 → 回退默认",
    mkCloudRepo("not a repo!", "", "", true), "dwightchiang/index-fund-data-sync");

// ============ ② 设置页入口 ============
console.log("\n--- ② 设置页 ---");
ok("★ 有数据仓库输入框", html.includes('id="dataRepoInput"'));
ok("★ 有保存按钮", html.includes('id="btnDataRepoSave"'));
ok("★ 提示建议 Private", html.includes("建议 Private"));
ok("★ 有 syncDataRepoInput 回填", html.includes("function syncDataRepoInput"));
ok("★ 启动时回填", /syncDataRepoInput\(\)/.test(html));

// ============ ③ 公开仓只写清单 ============
console.log("\n--- ③ 公开仓精简版 ---");
ok("★ 有 publicRepo()", html.includes("function publicRepo"));
ok("★ 有 pushPublicRoster()", html.includes("async function pushPublicRoster"));
const PP = sliceFn("async function pushPublicRoster");
ok("★ ★ 公开版 items 全空（不含分位/PE/PB）",
   /items:\{ l1:\{\}, l2:\{\}, l3:\{\} \}/.test(PP));
ok("★ ★ 公开版 recs 为空（不含定投记录）", /recs:\s*\[\]/.test(PP));
ok("★ ★ 公开版 orderSnaps 为空", /orderSnaps:\s*\[\]/.test(PP));
ok("★ 公开版保留 rows（Actions 要用）", /rows,/.test(PP) || /rows:\s*rows/.test(PP));
ok("★ 公开版保留 order", /order:\s*Array\.isArray\(state\.order\)/.test(PP));
ok("★ 同一仓库时不重复写", /if\(pub === cloudRepo\(\)\) return;/.test(PP));
ok("★ cloudPush 末尾调用", /pushPublicRoster\(\)\.catch/.test(html));

// ============ ④ 公开数据已清理 ============
console.log("\n--- ④ 公开仓库数据清理 ---");
try {
  const st = JSON.parse(fs.readFileSync("data/user-state.json", "utf8").replace(/^\uFEFF/, ""));
  const l1 = (st.items || {}).l1 || {};
  ok("★ ★ 公开文件里 items.l1 已清空", Object.keys(l1).length === 0, "还有 " + Object.keys(l1).length + " 条");
  ok("★ ★ 公开文件里 recs 已清空", (st.recs || []).length === 0);
  ok("★ 保留 rows 供 Actions 用", ((st.rows || {}).l1 || []).length > 0,
     "rows=" + ((st.rows || {}).l1 || []).length);
  ok("★ 有迁移说明", String(st._note || "").includes("私有仓"));
} catch (e) {
  ok("★ 读取 data/user-state.json", false, e.message);
}

console.log(`\n${bad ? `${bad} 项不符合预期（通过 ${pass}）` : `全部通过（${pass} 项）`}`);
process.exit(bad ? 1 : 0);
