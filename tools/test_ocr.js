// 图片 OCR 导入（Worker 转发腾讯云 OCR）
const fs = require("fs");
const html = fs.readFileSync("index.html", "utf8");
const wkj = fs.readFileSync("tools/worker.js", "utf8");

let bad = 0, pass = 0;
const ok = (n, c, e) => { c ? pass++ : bad++;
  console.log(`${c ? "✓" : "✗"} ${n}` + (c || !e ? "" : `\n    ${e}`)); };
const eq = (n, g, w) => { const s = JSON.stringify(g) === JSON.stringify(w);
  s ? pass++ : bad++;
  console.log(`${s ? "✓" : "✗"} ${n}` + (s ? "" : `\n    got=${JSON.stringify(g)}\n    want=${JSON.stringify(w)}`)); };

// ============ ① Worker 端 ============
console.log("--- ① Worker /ocr ---");
ok("★ 有 /ocr 路由", /if \(path === "\/ocr"\)/.test(wkj));
ok("★ 只接受 POST", /request\.method !== "POST"/.test(wkj));
ok("★ 从 env 读密钥（不硬编码）",
   wkj.includes("env.TENCENT_SECRET_ID") && wkj.includes("env.TENCENT_SECRET_KEY"));
ok("★ ★ 代码里没有明文密钥",
   !/secretId\s*[:=]\s*["'][A-Za-z0-9]{20,}/i.test(wkj));
ok("★ 未配置时返回 NO_KEY", wkj.includes('code: "NO_KEY"'));
ok("★ 有 tencentOcr 函数", wkj.includes("async function tencentOcr"));
ok("★ 用 TC3-HMAC-SHA256 签名", wkj.includes("TC3-HMAC-SHA256"));
ok("★ 调 GeneralBasicOCR", wkj.includes('"GeneralBasicOCR"'));
ok("★ 剥掉 data: 前缀", wkj.includes('replace(/^data:[^,]*,/, "")'));
ok("★ 返回 lines 数组", /return dets\.map/.test(wkj));
ok("★ 有 CORS 头", wkj.includes('"Access-Control-Allow-Origin": "*"'));

// ============ ② 页面端 ============
console.log("\n--- ② 页面 /ocr 调用 ---");
ok("★ 有选图按钮", html.includes('id="pastePickImg"'));
ok("★ 有 file input", html.includes('id="pasteFile"'));
ok("★ 有 ocrImage 函数", html.includes("async function ocrImage"));
ok("★ 压缩到 1600 长边", /const MAX = 1600;/.test(html));
ok("★ 用 jpeg 0.85 压缩", /toDataURL\("image\/jpeg", 0\.85\)/.test(html));
ok("★ POST 到 /ocr", /base \+ "\/ocr"/.test(html));
ok("★ fetchWithTimeout 支持 POST", /function fetchWithTimeout\(url, ms=8000, opts\)/.test(html));
ok("★ 保留 no-store / signal",
   /init\.cache = "no-store"/.test(html) && /init\.signal = ctl\.signal/.test(html));
ok("★ NO_KEY 时给明确指引",
   /去 Cloudflare → 你的 Worker → Settings → Variables/.test(html));
ok("★ 识别后自动触发预览",
   /\$\("#pasteBox"\)\.dispatchEvent\(new Event\("input"\)\)/.test(html));
ok("★ 失败时红色提示", html.includes('永远可用。", "#f87171"'));
ok("★ 允许重复选同一张", /\$\("#pasteFile"\)\.value = ""/.test(html));

// ============ ③ 导入对话框两种方式 ============
console.log("\n--- ③ 对话框 ---");
ok("★ 说明了两种方式", html.includes("方式一") && html.includes("方式二"));
ok("★ 保留粘贴框", html.includes('id="pasteBox"'));
ok("★ 保留解析预览", html.includes('id="pastePreview"'));

// ============ ④ 应急版：分位/顺序 ============
console.log("\n--- ④ 应急版修复 ---");
const emg = fs.readFileSync("dist/应急定投.html", "utf8");
ok("★ 应急版存在", emg.length > 100000);

function extract(name){
  const key = "const " + name + " = ";
  const i = emg.indexOf(key);
  if (i < 0) return null;
  let j = i + key.length, depth = 0, start = j, inStr = false, esc = false;
  for (; j < emg.length; j++) {
    const c = emg[j];
    if (inStr) { if (esc) esc = false; else if (c === "\\") esc = true; else if (c === '"') inStr = false; continue; }
    if (c === '"') { inStr = true; continue; }
    if (c === "{" || c === "[") depth++;
    else if (c === "}" || c === "]") { depth--; if (depth === 0) { j++; break; } }
  }
  return JSON.parse(emg.slice(start, j));
}
const PCT = extract("EMERGENCY_PCT");
const ROSTER = extract("EMERGENCY_ROSTER");
const QT = extract("EMERGENCY_QUOTES");

function txCode(code){
  if (/^(sh|sz|hk|us)/i.test(code)) return code.toLowerCase();
  if (/^\d{6}$/.test(code)) return (code[0]==="0"?"sh":code[0]==="3"?"sz":code[0]==="1"?"sz":code[0]==="5"?"sh":"sh")+code;
  return null;
}
let pctOk = 0, pctBad = [];
ROSTER.forEach(it=>{
  const a = PCT[it.code] || PCT[txCode(it.code)||it.code] || PCT[(txCode(it.code)||"").toUpperCase()];
  if (a && typeof a.min_pct === "number") pctOk++; else pctBad.push(it.name);
});
eq("★ ★ 40 个指数全都能读到分位", pctOk, ROSTER.length);
ok("  没有读不到分位的", pctBad.length === 0, pctBad.join(","));

let qOk = 0;
ROSTER.forEach(it=>{
  const v = QT[it.code];
  if (v && v.pct !== null && v.pct !== undefined) qOk++;
});
eq("★ 40 个指数都有涨跌", qOk, ROSTER.length);

// 顺序应与 state.order 一致
const st = JSON.parse(fs.readFileSync("data/user-state.json", "utf8"));
const ORDER = (st.order || []).map(x=>String(x).toUpperCase());
/* ★ 2026-12-18：不要把「第一个是 NDX」写死。
   云端 order 会被别的设备（比如手机）推送更新，第一位不一定是 NDX。
   这里只校验「应急文件的顺序 == 云端 order」，这才是真正要保证的一致性。 */
ok("★ 应急文件顺序与云端 order 一致",
   ROSTER.length >= 3 && ROSTER[0].code === ORDER[0] && ROSTER[1].code === ORDER[1],
   `roster[0..1]=${ROSTER[0]&&ROSTER[0].code}/${ROSTER[1]&&ROSTER[1].code} order[0..1]=${ORDER[0]}/${ORDER[1]}`);
ok("★ 清单里有 NDX", ROSTER.some(r => r.code === "NDX"));


// ============ ⑤ 免费兜底：本地 Tesseract ============
console.log("\n--- ⑤ 本地 OCR 兜底 ---");
ok("★ 有 ocrImageSmart（先云后本地）", html.includes("async function ocrImageSmart"));
ok("★ 有 ocrLocal（Tesseract）", html.includes("async function ocrLocal"));
ok("★ 有 loadTesseract 动态加载", html.includes("async function loadTesseract"));
ok("★ 用 jsdelivr CDN", html.includes("cdn.jsdelivr.net/npm/tesseract.js@5"));
ok("★ 用 chi_sim+eng 语言包", html.includes('"chi_sim+eng"'));
ok("★ Worker 复用（不每次重建）", /if\(!_tessWorker\)/.test(html));
ok("★ 有进度回调", /logger: m=>/.test(html));
ok("★ 云端失败会降级", /onStatus && onStatus\(.云端识别不可用/.test(html));
ok("★ 返回 via 标明来源", /via: "本地 Tesseract"/.test(html) && /via: "腾讯云 OCR"/.test(html));
ok("★ 未配置代理时也能降级", /cloudErr = new Error\("未配置代理地址"\)/.test(html));
ok("★ 选图时禁用按钮防重复", /\$\("#pastePickImg"\)\.disabled = true/.test(html));
ok("★ 失败时提示改用粘贴", /粘贴文字」方式，那条路永远可用/.test(html));

// 行为：模拟 ocrImageSmart 的降级
const smartSrc = html.slice(
  html.indexOf("async function ocrImageSmart"),
  html.indexOf("/* ---------- 图片 OCR 导入") > 0
    ? html.indexOf("/* ---------- 图片 OCR 导入")
    : html.indexOf("async function ocrImageViaWorker"));
ok("★ ocrImageSmart 先 try 云端", /try{[\s\S]{0,200}ocrImageViaWorker/.test(smartSrc));
ok("★ catch 后调 ocrLocal", /catch\(e\){ cloudErr = e; }[\s\S]{0,300}ocrLocal/.test(smartSrc));

console.log(`\n${bad ? `${bad} 项不符合预期（通过 ${pass}）` : `全部通过（${pass} 项）`}`);
process.exit(bad ? 1 : 0);
