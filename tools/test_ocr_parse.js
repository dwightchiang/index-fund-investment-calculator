// 用用户实测的腾讯 OCR 输出验证解析器
const fs = require("fs");
const html = fs.readFileSync("index.html", "utf8");

function slice(a, b) {
  const i = html.indexOf(a), j = html.indexOf(b, i + 1);
  if (i < 0 || j < 0) throw new Error("切不出来：" + a);
  return html.slice(i, j);
}
const SRC = slice("const OCR_NOISE_RE", "\n/* 把解析出的名称匹配到清单里的指数");
const M = new Function(SRC + "\nreturn { parsePasteText, pickOcrName, looksLikeOcrName };")();

// ★ 用户实测的腾讯 OCR 原始输出（竖排格式，每单元格一行）
const OCR_TEXT = `三
同花顺自选
 
O
上证指数
深证成指
创业板指
目
3673.08
10917.48
2379.98
38.011.05% 250.03 2 34%75,69 3.283
资金
资讯
持仓股票
持仓指数
十五五高成长
三
编辑
最新
涨幅
张跌
中证环保
1343.68
1.39%
18.45
1B082
工业有色
2952.6955
1.57%
45.5469
CS稀金属
1988.5849
2.30%
44,6777
938632
稀土产业
2077.2316
1.77%
36.0636
930594
中证现金流4382.5836
0.28%
12.3744
932365
云计算
5523.0648
1.34%
73.0745
9308
中证1000
6263.18
2.41%
147.26
180852
科创综指
1611.11
3.78%
58.74
18068
CS创新药
1808.1309
1.72%
30.4961
931152
动漫游戏
1355.7501
2.89%
38.0925
93090
细分化工
3019.6530
1.35%
40.2560
00081
存储芯片
2213.7129
6.06%
126.4570
98013
中证新能
1792.48
2.05%
36.09
39980
CS电池
2632.0378
2.55%
5.3256
93171
中证信创
1275.5838
2.02%
25.3074
93124
5G通信
1639.1057
3.16%
50.1511
93107
CS新能车
2865.18
2.16%
60.56
39997
人工智能
2112.0752
2.46%
50.7901
93107
创价值
3856.32
2.32%
87.55
39929
创业板50
2340.56
3.22%
72.91
39967
科创成长
1648.90
4.32%
68.31
18069
CNIFCF
4826.12
-0.20%
-9.83
98009
中国互联网
3246.0617
0.98%
31.4115
H11136
恒生科技指数
3570.41
1.35%
47.39
HS209
证券公司
677.32
1.32%
8.82
39997
CS消费50
15568.416
1.09%
168.6210
93113
消费龙头
11678.3416
0.84%
97.1920
93106
中证医疗
6714.48
2.34%
153.82
39998
中证500
6657.52
2.52%
163.36
18090
50AH优选5527.9635
0.55%
30.0233
950090
300价值
5139.4520
-0.08%
-3.9507
000919
中证生科
3091.3988
1.64%
49.8498
930743
中证消费
13950.06
1.52%
208.82
1B0932
中证白酒
7415.77
2.77%
199.56
399997
中证中药
8582.4153
1.09%
92.3980
93064
创成长
4715.14
4.33%
195.78
399296
创业板指
2379.98
3.28%
75.69
399006
中证全指
5055.3974
1.88%
93.2912
000985
存储芯片
2148.589
4.70%
96.501
886042
纳斯达克100
653.690
0.61%
3.960
QQQ
648.460
-0.80%
-5.230
NDX
26852.439
0.60%
161.062`;

let bad = 0, pass = 0;
const ok = (n, c, e) => { c ? pass++ : bad++;
  console.log(`${c ? "✓" : "✗"} ${n}` + (c || !e ? "" : `\n    ${e}`)); };
const eq = (n, g, w) => { const s = JSON.stringify(g) === JSON.stringify(w);
  s ? pass++ : bad++;
  console.log(`${s ? "✓" : "✗"} ${n}` + (s ? "" : `\n    got=${JSON.stringify(g)}\n    want=${JSON.stringify(w)}`)); };

const P = M.parsePasteText(OCR_TEXT);
console.log(`=== 解析结果：${P.length} 条 ===`);
P.forEach(p => console.log(`  ${p.name.padEnd(16)} ${p.pct > 0 ? "+" : ""}${p.pct}%`));

// 应识别出的关键条目（对照同花顺真值）
const WANT = {
  "中证环保": 1.39, "工业有色": 1.57, "CS稀金属": 2.30, "稀土产业": 1.77,
  "中证现金流": 0.28, "云计算": 1.34, "中证1000": 2.41, "科创综指": 3.78,
  "CS创新药": 1.72, "动漫游戏": 2.89, "细分化工": 1.35, "存储芯片": 6.06,
  "中证新能": 2.05, "CS电池": 2.55, "中证信创": 2.02, "5G通信": 3.16,
  "CS新能车": 2.16, "人工智能": 2.46, "创价值": 2.32, "创业板50": 3.22,
  "科创成长": 4.32, "CNIFCF": -0.20, "中国互联网": 0.98,
  "证券公司": 1.32, "CS消费50": 1.09, "消费龙头": 0.84, "中证医疗": 2.34,
  "中证500": 2.52, "50AH优选": 0.55, "300价值": -0.08, "中证生科": 1.64,
  "中证消费": 1.52, "中证白酒": 2.77, "中证中药": 1.09,
  "创成长": 4.33, "创业板指": 3.28, "中证全指": 1.88, "NDX": 0.60,
};

console.log("\n--- 逐项比对 ---");
let hit = 0, miss = [];
Object.entries(WANT).forEach(([name, want]) => {
  const got = P.find(x => x.name === name);
  if (got && Math.abs(got.pct - want) < 0.02) { hit++; }
  else miss.push(`${name}(期望${want}, 实际${got ? got.pct : "无"})`);
});
console.log(`  命中 ${hit}/${Object.keys(WANT).length}`);
if (miss.length) console.log("  未命中: " + miss.join(", "));

ok(`★ 至少解析出 35 条（实际 ${P.length}）`, P.length >= 35, String(P.length));
ok(`★ 关键条目命中率 ≥ 34/${Object.keys(WANT).length}`, hit >= 34, `命中 ${hit}`);

// 噪声不能被当成指数
const badNames = P.filter(p => /^(三|目|O|首|电|资讯|资金|编辑|最新|涨幅|张跌|上证指数|深证成指)$/.test(p.name));
eq("★ 表头/UI 噪声没有被误认", badNames.map(x => x.name), []);

// 抽几个精确校验
["中证环保", "CS电池", "创成长", "存储芯片", "NDX"].forEach(n => {
  const g = P.find(x => x.name === n);
  eq(`  ${n} = ${WANT[n]}%`, g ? g.pct : null, WANT[n]);
});


// ============ OCR 引擎选择（2026-12-11）============
console.log("\n--- OCR 引擎选择 ---");
ok("★ 有 ocrEngineNow", html.includes("function ocrEngineNow"));
ok("★ 设置页/对话框有 3 个引擎按钮",
   html.includes('id="ocrEngAuto"') && html.includes('id="ocrEngTencent"') && html.includes('id="ocrEngLocal"'));
ok("★ 默认 auto", /v === "tencent" \|\| v === "local"\) \? v : "auto"/.test(html));
ok("★ tencent 模式失败不降级", /已按设置不降级/.test(html));
ok("★ local 模式不联网", /Tesseract，不联网/.test(html));
ok("★ auto 模式仍会降级", /云端识别不可用/.test(html));
ok("★ 有 syncOcrEngineBtns 同步高亮", html.includes("function syncOcrEngineBtns"));
ok("★ 选择存进 state.ocrEngine", html.includes("state.ocrEngine ="));

// 引擎行为模拟
function pickEngine(v){ return (v === "tencent" || v === "local") ? v : "auto"; }
eq("未设置 → auto", pickEngine(undefined), "auto");
eq("tencent → tencent", pickEngine("tencent"), "tencent");
eq("local → local", pickEngine("local"), "local");
eq("非法值 → auto", pickEngine("xxx"), "auto");

console.log(`\n${bad ? `${bad} 项不符合预期（通过 ${pass}）` : `全部通过（${pass} 项）`}`);
process.exit(bad ? 1 : 0);
