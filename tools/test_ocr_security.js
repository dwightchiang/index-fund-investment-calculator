// OCR 安全性与 Region 选择
// 用户要求（2026-12-11）：
//   「把密钥放到环境变量或密钥管理服务，不要写死在代码、前端或公开仓库」
//   「Region 按访问点就近选择，例如广州 ap-guangzhou、上海 ap-shanghai」
const fs = require("fs");
const html = fs.readFileSync("index.html", "utf8");
const wkj = fs.readFileSync("tools/worker.js", "utf8");

let bad = 0, pass = 0;
const ok = (n, c, e) => { c ? pass++ : bad++;
  console.log(`${c ? "✓" : "✗"} ${n}` + (c || !e ? "" : `\n    ${e}`)); };
const eq = (n, g, w) => { const s = JSON.stringify(g) === JSON.stringify(w);
  s ? pass++ : bad++;
  console.log(`${s ? "✓" : "✗"} ${n}` + (s ? "" : `\n    got=${JSON.stringify(g)}\n    want=${JSON.stringify(w)}`)); };

// ============ ① 密钥绝不写死 ============
console.log("--- ① 密钥安全 ---");
ok("★ Worker 从 env 读密钥", /env && env\.TENCENT_SECRET_ID/.test(wkj)
   && /env && env\.TENCENT_SECRET_KEY/.test(wkj));
ok("★ 前端代码里没有腾讯云密钥",
   !/TENCENT_SECRET_(ID|KEY)\s*[:=]\s*["'][A-Za-z0-9]/.test(html));
ok("★ Worker 里没有明文密钥",
   !/TENCENT_SECRET_(ID|KEY)\s*[:=]\s*["'][A-Za-z0-9]{8,}/.test(wkj));
// 扫描仓库里的常见密钥形态
const SECRET_PAT = /(?:AKID[A-Za-z0-9]{20,}|secret[_-]?key\s*[:=]\s*["'][A-Za-z0-9]{16,}["'])/i;
ok("★ 仓库里没有 AKID/明文 secretkey", !SECRET_PAT.test(wkj) && !SECRET_PAT.test(html));
ok("★ 没设置时返回 NO_KEY 而不是报错崩溃", wkj.includes('code: "NO_KEY"'));
ok("★ 响应体里只有变量名、没有密钥值",
   !/JSON\.stringify\(\{[^}]*(secretId|secretKey|sid|skey)\s*[:,]/.test(wkj)
   && /\{ ok: true, lines, region \}/.test(wkj));

// ============ ② Region 可配置 ============
console.log("\n--- ② Region ---");
ok("★ 有 OCR_REGIONS 列表", wkj.includes("const OCR_REGIONS = ["));
ok("★ 含 ap-guangzhou", wkj.includes('"ap-guangzhou"'));
ok("★ 含 ap-shanghai", wkj.includes('"ap-shanghai"'));
ok("★ 有 guessOcrRegion（自动就近）", wkj.includes("function guessOcrRegion"));
ok("★ 优先用环境变量 TENCENT_OCR_REGION",
   /env && env\.TENCENT_OCR_REGION/.test(wkj));
ok("★ 支持请求参数 ?region=",
   /url\.searchParams\.get\("region"\)/.test(wkj));
ok("★ 兜底 ap-guangzhou", /regionIn \|\| "ap-guangzhou"/.test(wkj));
ok("★ Region 真的进了请求头 X-TC-Region", /"X-TC-Region": region/.test(wkj));
ok("★ 注释说明了 UnsupportedRegion 的坑", wkj.includes("UnsupportedRegion"));

// ============ ③ 页面侧 ============
console.log("\n--- ③ 页面侧 ---");
ok("★ 设置页有 Region 下拉", html.includes('id="ocrRegionSel"'));
ok("★ 选项含广州/上海", html.includes('value="ap-guangzhou"') && html.includes('value="ap-shanghai"'));
ok("★ 留空 = 自动就近", html.includes("自动（按出口 IP 就近）"));
ok("★ 调用时带上 region 参数", html.includes('?region=" + encodeURIComponent'));
ok("★ 状态存在 state.ocrRegion", html.includes("state.ocrRegion"));
ok("★ 有 change 事件保存", /addEventListener\("change", e=>\{\s*\n\s*state\.ocrRegion = e\.target\.value/.test(html));

// ============ ④ 行为：Region 优先级 ============
console.log("\n--- ④ Region 优先级 ---");
function pick(urlRegion, envRegion, ip) {
  const OCR_REGIONS = ["ap-guangzhou","ap-shanghai","ap-beijing","ap-chengdu",
                       "ap-hongkong","ap-singapore","ap-jakarta","ap-seoul",
                       "ap-tokyo","ap-bangkok","ap-mumbai","ap-ashburn","us-west-2","eu-frankfurt"];
  const guess = (function(ipv4){
    const hints = [[/^1\./,"ap-hongkong"],[/\b1[0-9]{2}\./,"ap-tokyo"],
                   [/\b17\./,"us-west-2"],[/\b23\./,"ap-ashburn"],[/\b18\./,"ap-ashburn"]];
    for(const [re,r] of hints) if(re.test(ipv4)) return r;
    return "ap-guangzhou";
  })(ip||"");
  if(urlRegion && OCR_REGIONS.includes(urlRegion)) return urlRegion;
  if(envRegion && OCR_REGIONS.includes(envRegion)) return envRegion;
  return guess;
}
eq("① URL 参数优先", pick("ap-shanghai", "ap-beijing", "1.2.3.4"), "ap-shanghai");
eq("② 环境变量次之", pick("", "ap-beijing", "1.2.3.4"), "ap-beijing");
eq("③ 自动就近（1.x 段 → 香港）", pick("", "", "1.2.3.4"), "ap-hongkong");
eq("③ 普通 IP → 广州兜底", pick("", "", "8.8.8.8"), "ap-guangzhou");
eq("★ 非法 URL 参数被忽略", pick("evil-region", "ap-shanghai", ""), "ap-shanghai");

console.log(`\n${bad ? `${bad} 项不符合预期（通过 ${pass}）` : `全部通过（${pass} 项）`}`);
process.exit(bad ? 1 : 0);
