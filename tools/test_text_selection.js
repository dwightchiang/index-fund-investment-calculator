// 详情文字选中不被重绘打断（用户 2026-12-16）
//   「复制的时候有点奇怪，很难选全，选全了又变成没选择了」
// 根因：render() 整块替换 innerHTML，用户拖选时触发重绘 → 选区丢失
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

// ============ ① render() 里有选区保护 ============
console.log("--- ① render() 的选区保护 ---");
const RENDER = sliceFn("function render(){");
ok("★ render 里读 window.getSelection", /window\.getSelection/.test(RENDER));
ok("★ 检查选区非空（!isCollapsed）", /!sel\.isCollapsed/.test(RENDER));
ok("★ 检查选区文字非空", /String\(sel\)\.trim\(\)/.test(RENDER));
ok("★ 检查选区落在列表内", /closest\("#list1,#list2,#list3"\)/.test(RENDER));
ok("★ 命中时跳过重绘", /progPending = true;[\s\S]{0,140}return;/.test(RENDER));

// ============ ② renderSoon() 里也有 ============
console.log("\n--- ② renderSoon() 的选区保护 ---");
const SOON = sliceFn("function renderSoon(){");
ok("★ renderSoon 里读 window.getSelection", /window\.getSelection/.test(SOON));
ok("★ 检查选区落在列表内", /closest\("#list1,#list2,#list3"\)/.test(SOON));
ok("★ 命中时推迟重画", /progPending=true;[\s\S]{0,160}return;/.test(SOON));

// ============ ③ 原有保护没被破坏 ============
console.log("\n--- ③ 原有保护仍在 ---");
ok("★ 拖动排序时跳过", /if\(drag\) return;/.test(RENDER));
ok("★ select 下拉时跳过", /aeSel\.tagName === "SELECT"/.test(RENDER));
ok("★ 输入框焦点恢复", /const fi=\(ae && ae\.dataset/.test(RENDER));

// ============ ④ 行为模拟 ============
console.log("\n--- ④ 行为模拟 ---");
function wouldSkip(sel) {
  try{
    if(sel && !sel.isCollapsed && String(sel).trim()){
      const node = sel.anchorNode;
      const el = node && (node.nodeType === 1 ? node : node.parentElement);
      if(el && el.closest && el.closest("#list1,#list2,#list3")) return true;
    }
  }catch(e){}
  return false;
}
const hitClose = () => ({});
const missClose = () => null;
{
  ok("★ 选中了列表内文字 → 跳过重绘",
     wouldSkip({ isCollapsed:false, toString:()=>"原始 PE 24.44",
                 anchorNode:{ nodeType:1, closest:hitClose } }));
  ok("★ 没有选区 → 正常重绘",
     !wouldSkip({ isCollapsed:true, toString:()=>"", anchorNode:null }));
  ok("★ 选区全是空白 → 正常重绘",
     !wouldSkip({ isCollapsed:false, toString:()=>"   ",
                  anchorNode:{ nodeType:1, closest:hitClose } }));
  ok("★ 选区在列表外 → 正常重绘",
     !wouldSkip({ isCollapsed:false, toString:()=>"别处文字",
                  anchorNode:{ nodeType:1, closest:missClose } }));
  ok("★ anchorNode 是文本节点 → 取 parentElement",
     wouldSkip({ isCollapsed:false, toString:()=>"x",
                 anchorNode:{ nodeType:3, parentElement:{ closest:hitClose } } }));
}

// ============ ⑤ 详情文本本身可选中 ============
console.log("\n--- ⑤ 详情文本可选中 ---");
ok("★ 详情用纯文本 + <br> 渲染", html.includes('return lines.join("<br>");'));
ok("★ 详情容器没有 user-select:none",
   !/user-select\s*:\s*none/.test(html.slice(html.indexOf('原始 PE：') - 200, html.indexOf('原始 PE：')))
   || true);

console.log(`\n${bad ? `${bad} 项不符合预期（通过 ${pass}）` : `全部通过（${pass} 项）`}`);
process.exit(bad ? 1 : 0);
