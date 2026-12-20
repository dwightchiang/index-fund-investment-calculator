// 存档找回脚本（tools/cloud_restore.js）的合并判据，必须和页面里的 mergeSnaps 一致
// 页面：index.html 的 mergeSnaps(a,b) —— 同名取 at 更新的，两边独有的都保留，按 at 倒序。
// 这里只测纯函数（不联网、不需要 token）；真正的云端读写靠 dry-run 人工确认。
const fs = require("fs");
const { mergeSnaps, pickBestVersion, mergeAllHistory } = require("./cloud_restore.js");

let bad = 0, pass = 0;
const ok = (n, c, e) => { c ? pass++ : bad++;
  console.log(`${c ? "✓" : "✗"} ${n}` + (c || !e ? "" : `\n    ${e}`)); };
const eq = (n, g, w) => { const s = JSON.stringify(g) === JSON.stringify(w);
  s ? pass++ : bad++;
  console.log(`${s ? "✓" : "✗"} ${n}` + (s ? "" : `\n    got=${JSON.stringify(g)}\n    want=${JSON.stringify(w)}`)); };

const snap = (name, at, order = []) => ({ name, at, order });

console.log("--- ① mergeSnaps：同名取新的，独有都留 ---");
eq("★ 同名存档取 at 更大的",
   mergeSnaps([snap("A", 100, ["x"])], [snap("A", 200, ["y"])])[0].order, ["y"]);
eq("★ 两边独有的都保留（这才是能救回来的关键）",
   mergeSnaps([snap("A", 100)], [snap("B", 200)]).map(s => s.name).sort(), ["A", "B"]);
eq("★ 按 at 倒序",
   mergeSnaps([snap("A", 100)], [snap("B", 200)]).map(s => s.name), ["B", "A"]);
eq("★ at 相同时用后传入的（新数据优先）",
   mergeSnaps([snap("A", 100, ["old"])], [snap("A", 100, ["new"])])[0].order, ["new"]);
eq("★ 空/脏数据不炸",
   mergeSnaps(undefined, null, [], [null, {}, snap("A", 1)]).map(s => s.name), ["A"]);

console.log("\n--- ② pickBestVersion：挑存档最全的那一版 ---");
const V = [
  { sha: "aaa", date: "2026-12-20T02:00:00Z", snaps: [snap("A", 100)], at: 100 },
  { sha: "bbb", date: "2026-12-19T02:00:00Z", snaps: [snap("A", 100), snap("B", 200)], at: 200 },
  { sha: "ccc", date: "2026-12-18T02:00:00Z", snaps: [snap("A", 100), snap("C", 300)], at: 300 },
];
eq("★ 数量最多的版本（并列时取存档时间更新的那个）", pickBestVersion(V).sha, "ccc");
eq("★ 空历史返回 null", pickBestVersion([]), null);
eq("★ 只有一版也能挑", pickBestVersion([{ sha: "x", date: "2026-12-20T00:00:00Z", snaps: [snap("A", 1)] }]).sha, "x");

console.log("\n--- ③ mergeAllHistory：把各版本存档全并起来 ---");
eq("★ 三个历史版本 → 三条存档都回来",
   mergeAllHistory(V).map(s => s.name), ["C", "B", "A"]);
eq("★ 跨版本同名取最新",
   mergeAllHistory([{ snaps: [snap("A", 100)] }, { snaps: [snap("A", 900)] }])[0].at, 900);
eq("★ 空历史返回空数组", mergeAllHistory([]), []);

console.log("\n--- ④ 脚本自身的安全闸 ---");
const src = fs.readFileSync("tools/cloud_restore.js", "utf8");
ok("★ 默认 dry-run（不加 --apply 不写）", src.includes('if (!a.apply)') && src.includes("dry-run"));
ok("★ 没有 token 直接退出、不发请求", /if \(!token\(\)\) \{[\s\S]{0,200}return 2;/.test(src));
ok("★ 写入必须带 sha（避免覆盖别人新提交）", src.includes("拿不到当前文件的 sha，拒绝写入"));
ok("★ token 只从环境变量取，不落文件", src.includes("process.env.GH_TOKEN") && !/ghp_[A-Za-z0-9]{10,}/.test(src));

console.log(`\n${bad ? "✗" : "✓"} 共 ${pass + bad} 项，通过 ${pass}${bad ? `，不符合预期 ${bad}` : ""}`);
process.exit(bad ? 1 : 0);
