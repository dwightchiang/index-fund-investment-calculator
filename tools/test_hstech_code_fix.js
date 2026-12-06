// 复现用户的真实状态，验证去重后 code 变成 HSTECH、回撤能查到
const fs = require("fs");
const path = require("path");
const html = fs.readFileSync("index.html", "utf8");
function slice(a, b) {
  const i = html.indexOf(a), j = html.indexOf(b, i + 1);
  if (i < 0 || j < 0) throw new Error("切不出来：" + a);
  return html.slice(i, j);
}

let bad = 0, pass = 0;
const ok = (n, c, e) => { c ? pass++ : bad++;
  console.log(`${c ? "✓" : "✗"} ${n}` + (c || !e ? "" : `\n    ${e}`)); };
const eq = (n, g, w) => { const s = JSON.stringify(g) === JSON.stringify(w);
  s ? pass++ : bad++;
  console.log(`${s ? "✓" : "✗"} ${n}` + (s ? "" : `\n    got=${JSON.stringify(g)}\n    want=${JSON.stringify(w)}`)); };

const FN = slice("function dedupHstechRows", "/* 一次性修正：把置顶功能行");
function build(state) {
  return new Function("state", "save", FN + "\nreturn dedupHstechRows;")(state, () => {});
}
const HS = x => ["HS2083", "HSTECH"].includes(String(x.code).toUpperCase());

// ---------- 用户截图里的真实情况：只有 HS2083 一行 ----------
console.log("--- A. 只有 HS2083（用户截图的状态）---");
let st = {
  list1: [
    { id:"1", code:"399997", name:"中证白酒", min:"", unit:10 },
    { id:"2", code:"H11136", name:"中国互联网", min:"", unit:10 },
    { id:"3", code:"HS2083", name:"恒生科技指数", min:"", unit:10 },
    { id:"4", code:"000922", name:"中证红利", min:"", unit:10 },
  ],
  order: ["399997", "H11136", "HS2083", "000922"],
};
build(st)();

const row = st.list1.find(HS);
ok("★ 还剩一条恒生科技", st.list1.filter(HS).length === 1);
ok("★ 关键：code 改成了 HSTECH（不是还留着 HS2083）",
   row.code === "HSTECH", "code=" + row.code);
ok("★ bfw 标记也在", row.bfw === "HSTECH", "bfw=" + row.bfw);
eq("名字统一", row.name, "恒生科技");
eq("★ order 里也换成了 HSTECH，位置不变",
   st.order, ["399997", "H11136", "HSTECH", "000922"]);
ok("★ order 里不再有 HS2083", !st.order.includes("HS2083"), JSON.stringify(st.order));

// ---------- B. 两条都在（HS2083 + HSTECH）----------
console.log("\n--- B. 两条都在 ---");
let st2 = {
  list1: [
    { id:"1", code:"399997", name:"中证白酒", min:"", unit:10 },
    { id:"2", code:"H11136", name:"中国互联网", min:"", unit:10 },
    { id:"3", code:"HS2083", name:"恒生科技指数", min:"2.5", unit:10 },
    { id:"4", code:"HSTECH", name:"恒生科技", min:"", unit:10, bfw:"HSTECH" },
    { id:"5", code:"000922", name:"中证红利", min:"", unit:10 },
  ],
  order: ["399997", "H11136", "HS2083", "HSTECH", "000922"],
};
build(st2)();
const row2 = st2.list1.find(HS);
ok("只剩一条", st2.list1.filter(HS).length === 1);
eq("★ code 是 HSTECH", row2.code, "HSTECH");
ok("★ 保留了 HS2083 上用户手填的分位 2.5", row2.min === "2.5", "min=" + row2.min);
// 合并后 code 已改成 HSTECH，order 里就该正好一个
ok("★ order 只剩一个恒生科技",
   st2.order.filter(c=>c==="HSTECH").length === 1 && !st2.order.includes("HS2083"),
   JSON.stringify(st2.order));
eq("位置在「中国互联网」之后", st2.order, ["399997", "H11136", "HSTECH", "000922"]);

// ---------- C. 幂等 ----------
console.log("\n--- C. 幂等 ---");
const before = JSON.stringify({ l: st2.list1.map(x=>x.code), o: st2.order });
ok("再跑一次不变", build(st2)() === false);
eq("状态完全一致", JSON.stringify({ l: st2.list1.map(x=>x.code), o: st2.order }), before);

// ---------- D. 回撤查询：code=HSTECH 现在能查到 ----------
console.log("\n--- D. 回撤真能查到 ---");
const dd = JSON.parse(fs.readFileSync("data/drawdowns.json", "utf8"));
ok("★ data/drawdowns.json 有 HSTECH", !!(dd.items || {}).HSTECH);
ok("★ 去重后的 code 能在 JSON 里命中",
   !!(dd.items || {})[row.code], "code=" + row.code);
const it = dd.items.HSTECH;
if (it) {
  console.log(`  查到：24以来 ${it.dd24}% / 10年 ${it.dd10}% / 历史 ${it.ddAll}%`);
  ok("★ 三个回撤都有值",
     typeof it.dd24 === "number" && typeof it.dd10 === "number" && typeof it.ddAll === "number");
}

// ---------- E. 源码：三处都必须改 code ----------
console.log("\n--- E. 源码 ---");
ok("★ 合并分支里 keep.code = \"HSTECH\"",
   /keep\.code = "HSTECH"/.test(html));
ok("★ 单行分支里 hs\[0\].code = \"HSTECH\"",
   /hs\[0\]\.code = "HSTECH"/.test(html));
ok("★ 注释说明了「不改 code 就查不到回撤」",
   html.includes("code 还留着 HS2083 就永远查不到"));

console.log(`\n${bad ? `${bad} 项不符合预期（通过 ${pass}）` : `全部通过（${pass} 项）`}`);
process.exit(bad ? 1 : 0);
