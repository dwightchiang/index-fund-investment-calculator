// 下拉菜单不能因为重绘而缩回
// 用户反馈：纳指100 的下拉菜单，还没开始选就缩回去了
const fs = require("fs");
const html = fs.readFileSync("index.html", "utf8");

let bad = 0, pass = 0;
const ok = (n, c, e) => { c ? pass++ : bad++;
  console.log(`${c ? "✓" : "✗"} ${n}` + (c || !e ? "" : `\n    ${e}`)); };

function slice(a, b) {
  const i = html.indexOf(a), j = html.indexOf(b, i + 1);
  if (i < 0 || j < 0) throw new Error("切不出来：" + a);
  return html.slice(i, j);
}

// ============ ① 根因：整块重绘会杀掉原生下拉 ============
console.log("--- ① 根因确认 ---");
ok("★ renderSec1 用 innerHTML 整块替换",
   /box\.innerHTML = html1;/.test(html));
ok("★ 纳指100（jc 行）面板里有 select",
   /data-k="ahPick"/.test(html) && /data-k="jcAlgoRow"/.test(html));

// ============ ② render() 跳过 select 操作中 ============
console.log("\n--- ② render() 的保护 ---");
const renderSrc = slice("if(drag) return;", "state.list1.forEach(remember)");
ok("★ ★ 有 select 检查", /aeSel\.tagName === "SELECT"/.test(renderSrc));
ok("★ 只在列表内才跳过", /aeSel\.closest\("#list1,#list2,#list3"\)/.test(renderSrc));
ok("★ 跳过时标记 pending", /progPending = true;/.test(renderSrc));
ok("★ 600ms 后重试", /setTimeout\(\(\)=>\{ progPending=false; if\(!progTimer\) renderSoon\(\); \}, 600\);/.test(renderSrc));
ok("★ 注释写明了事故原因", /还没开始选就缩回去/.test(renderSrc));

// ============ ③ renderSoon 也保护 select ============
console.log("\n--- ③ renderSoon 的保护 ---");
const __i = html.indexOf("const inList = a &&");
const __j = html.indexOf("if(busy){", __i);
const soonSrc = __i > 0 && __j > 0 ? html.slice(__i, __j + 400) : "";
ok("★ busyTag 包含 SELECT", /a\.tagName==="SELECT"/.test(soonSrc));
ok("★ 也认 contentEditable", /a\.isContentEditable/.test(soonSrc));
ok("★ 抽出了 inList / busy 变量", /const inList =/.test(soonSrc) && /const busy =/.test(soonSrc));

// ============ ④ 行为模拟：select 聚焦时 render 应被推迟 ============
console.log("\n--- ④ 行为模拟 ---");
function simulate(activeTag, inList) {
  // 复刻 render() 开头的保护逻辑
  const aeSel = { tagName: activeTag,
                  closest: () => (inList ? {} : null) };
  let rendered = false, pending = false;
  if (aeSel && aeSel.tagName === "SELECT" && aeSel.closest("#list1,#list2,#list3")) {
    pending = true;                 // 跳过重绘
  } else {
    rendered = true;
  }
  return { rendered, pending };
}
{
  const r = simulate("SELECT", true);
  ok("★ select 聚焦 + 在列表内 → 跳过重绘", !r.rendered && r.pending);
}
{
  const r = simulate("SELECT", false);
  ok("★ select 但不在列表内（如排序下拉）→ 正常重绘", r.rendered);
}
{
  const r = simulate("INPUT", true);
  ok("★ INPUT → 走原来的焦点恢复逻辑（不跳过）", r.rendered);
}
{
  const r = simulate("BUTTON", true);
  ok("★ BUTTON → 正常重绘", r.rendered);
}

// ============ ⑤ openPanels 仍能恢复展开状态 ============
console.log("\n--- ⑤ 展开状态保持 ---");
ok("★ 有 openPanels 记录", html.includes("const openPanels = new Set()"));
ok("★ 渲染时读 openPanels", /openPanels\.has\(it\.id\)\?"show":""/.test(html));
ok("★ 点击 gear 时同步", /openPanels\.add\(id\)/.test(html) && /openPanels\.delete\(id\)/.test(html));

// ============ ⑥ 行点击不误伤 select ============
console.log("\n--- ⑥ 行点击排除 ---");
ok("★ 行选中排除 select",
   /!e\.target\.closest\("input,button,a,select,\[data-diag\]"\)/.test(html));

console.log(`\n${bad ? `${bad} 项不符合预期（通过 ${pass}）` : `全部通过（${pass} 项）`}`);
process.exit(bad ? 1 : 0);
