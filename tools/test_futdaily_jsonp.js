// 验证：loadScriptText 对「数组变量」现在能不能正确返回
const fs = require("fs");
const vm = require("vm");

const html = fs.readFileSync("index.html", "utf8");
function slice(a, b) {
  const i = html.indexOf(a), j = html.indexOf(b, i + 1);
  if (i < 0 || j < 0) throw new Error("切不出来：" + a);
  return html.slice(i, j);
}

class El {
  constructor(tag = "DIV") {
    this.tagName = tag; this.value = ""; this.dataset = {}; this.style = {};
    this.classList = { add(){}, remove(){}, toggle(){}, contains: () => false };
  }
  addEventListener() {} appendChild() {} remove() {} setAttribute() {}
  getAttribute() { return null; }
}
const sandbox = {
  console,
  document: { createElement: t => new El(t.toUpperCase()), head: { appendChild() {} },
              querySelector: () => null, querySelectorAll: () => [], addEventListener() {} },
  window: {},
  localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
  setTimeout, clearTimeout, setInterval: () => {}, clearInterval,
  fetch: () => Promise.reject(new Error("offline")),
  location: { hostname: "127.0.0.1", origin: "http://127.0.0.1", pathname: "/" },
  navigator: { userAgent: "node" },
  URL, TextEncoder, TextDecoder,
};
sandbox.window = Object.assign({}, sandbox);
sandbox.globalThis = sandbox;
vm.createContext(sandbox);

// 只取 loadScriptText 这个函数
vm.runInContext(slice("function loadScriptText", "function txCode("), sandbox);

// 模拟脚本加载：往 window 上挂一个数组，然后触发 onload
function fakeLoad(varName, value) {
  return new Promise((resolve, reject) => {
    sandbox.document.head.appendChild = (s) => {
      sandbox.window[varName] = value;
      setTimeout(() => { try { s.onload(); } catch (e) { reject(e); } }, 0);
    };
    sandbox.loadScriptText("https://example.com/x.js", 3000, "utf-8", varName)
      .then(resolve, reject);
  });
}

(async () => {
  let ok = 0, bad = 0;
  const check = (name, cond, extra) => {
    cond ? ok++ : bad++;
    console.log(`${cond ? "✓" : "✗"} ${name}` + (cond || !extra ? "" : `\n    ${extra}`));
  };

  // ① 数组（期货日线就是这样）
  const arr = [{ date: "2026-12-03", close: "27738.000" }, { date: "2026-12-02", close: "27376" }];
  let got = null, err = null;
  try { got = await fakeLoad("__futDaily", arr); } catch (e) { err = e.message; }
  check("★ 数组变量能返回（修复前这里会 reject）", err === null, "抛了：" + err);
  check("★ 返回的就是数组本身", Array.isArray(got), JSON.stringify(got));
  check("★ 数组内容正确", got && got.length === 2 && got[0].close === "27738.000",
        JSON.stringify(got));

  // ② 字符串（新浪行情那种）仍按老格式拼
  got = null; err = null;
  try { got = await fakeLoad("hq_str_hf_NQ", "27727.345,,27740"); } catch (e) { err = e.message; }
  check("字符串变量仍返回 hq_str_x=\"...\" 格式",
        got === 'hq_str_hf_NQ="27727.345,,27740"', String(got));

  // ③ 变量不存在 → 要 reject（不能静默成功）
  err = null;
  try { await fakeLoad("__notExist", undefined); } catch (e) { err = e.message; }
  check("变量不存在时 reject", err !== null, "居然成功了");

  // ④ 变量被清掉（防止污染全局）
  check("读完会删掉 window 上的变量", sandbox.window.__futDaily === undefined,
        String(sandbox.window.__futDaily));

  console.log(`\n${bad ? `${bad} 项不符合预期（通过 ${ok}）` : `全部通过（${ok} 项）`}`);
  process.exit(bad ? 1 : 0);
})();
