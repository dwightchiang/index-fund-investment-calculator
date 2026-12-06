// 恒生科技：位置保留 + 云端拉取后不再变两条
const fs = require("fs");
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

const FN_SRC = slice("function dedupHstechRows", "/* 一次性修正：把置顶功能行");
function build(state) {
  return new Function("state", "save", FN_SRC + "\nreturn dedupHstechRows;")(
    state, () => {}
  );
}
const HS = x => ["HS2083", "HSTECH"].includes(String(x.code).toUpperCase());

// ---------- 场景 A：两条都在，用户把 HSTECH 排在「中国互联网」之后 ----------
console.log("--- A. 去重 + 位置保留 ---");
let st = {
  list1: [
    { id:"1", code:"399997", name:"中证白酒", min:"", unit:10 },
    { id:"2", code:"H11136", name:"中国互联网", min:"", unit:10 },
    { id:"3", code:"HS2083", name:"恒生科技指数", min:"", unit:10 },
    { id:"4", code:"HSTECH", name:"恒生科技", min:"", unit:10, bfw:"HSTECH" },
    { id:"5", code:"000922", name:"中证红利", min:"", unit:10 },
  ],
  order: ["399997", "H11136", "HSTECH", "HS2083", "000922"],
  bfwDedupVer: 1,   // 故意置位：验证现在不依赖这个标记
};
let dedup = build(st);
const changed = dedup();

ok("★ bfwDedupVer 已置位时仍然去重（幂等）", changed === true);
eq("合并成一条", st.list1.filter(HS).length, 1);
eq("留下 BFW 那条", st.list1.filter(HS)[0].code, "HSTECH");
eq("★ 恒生科技仍在「中国互联网」之后", st.order, ["399997", "H11136", "HSTECH", "000922"]);
ok("★ 没有跑到最底部", st.order[st.order.length - 1] !== "HSTECH", JSON.stringify(st.order));

// ---------- 场景 B：再跑一次，不应有变化 ----------
console.log("\n--- B. 幂等 ---");
const beforeOrder = JSON.stringify(st.order);
const again = dedup();
ok("第二次返回 false", again === false, "changed=" + again);
eq("顺序不变", JSON.stringify(st.order), beforeOrder);
eq("行数不变", st.list1.length, 4);

// ---------- 场景 C：cloudPull 把两条并回来 ----------
console.log("\n--- C. cloudPull 后重新合并 ---");
st.list1.push({ id:"6", code:"HS2083", name:"恒生科技指数", min:"", unit:10 });
st.order.push("HS2083");
const fixed = dedup();
ok("★ 云端并回来后能再次合并", fixed === true);
eq("★ 又只剩一条", st.list1.filter(HS).length, 1);
eq("★ 位置依然正确", st.order, ["399997", "H11136", "HSTECH", "000922"]);

// ---------- 场景 D：只有老行 → 就地改造，位置不变 ----------
console.log("\n--- D. 只有老行 ---");
let st2 = {
  list1: [
    { id:"1", code:"399997", name:"中证白酒", min:"4.2", unit:10 },
    { id:"3", code:"HS2083", name:"恒生科技指数", min:"3.1", unit:10 },
  ],
  order: ["399997", "HS2083"],
};
build(st2)();
eq("行数不变（不新增）", st2.list1.length, 2);
eq("HS2083 标记成 BFW", st2.list1[1].bfw, "HSTECH");
// ★ code 也要改成 HSTECH（回撤数据按 HSTECH 存，不改就查不到）
eq("★ code 改成 HSTECH", st2.list1[1].code, "HSTECH");
eq("★ 用户手填的分位保留", st2.list1[1].min, "3.1");
eq("名字改成恒生科技", st2.list1[1].name, "恒生科技");
eq("★ 位置不变（代码换成 HSTECH，位置还是第 2 个）", st2.order, ["399997", "HSTECH"]);

// ---------- 场景 E：一条都没有，不应新增 ----------
console.log("\n--- E. 本来就一条都没有 ---");
let st3 = { list1: [{ id:"1", code:"399997", name:"中证白酒" }], order: ["399997"] };
const r3 = build(st3)();
ok("没有恒生科技时不报错、不加行", r3 === false && st3.list1.length === 1, "changed=" + r3);

// ---------- 源码接线 ----------
console.log("\n--- 接线 ---");
// 只检查「代码里」不再有守卫（注释里提到历史原因是可以的）
ok("★ dedupHstechRows 不再有版本号守卫",
   !/if\(\(state\.bfwDedupVer/.test(html) && !/state\.bfwDedupVer\s*=/.test(html),
   "仍有 bfwDedupVer 守卫或赋值");
ok("★ 有接管位置的逻辑", html.includes("接管被删掉那条在 order 里的位置"));
ok("★ cloudPull 里调用了它",
   /let n = mergeRoster\(cur\.content\);[\s\S]{0,400}if\(dedupHstechRows\(\)\) n\+\+;/.test(html));
ok("★ 启动时仍调用", /dedupHstechRows\(\);/.test(html));

console.log(`\n${bad ? `${bad} 项不符合预期（通过 ${pass}）` : `全部通过（${pass} 项）`}`);
process.exit(bad ? 1 : 0);
