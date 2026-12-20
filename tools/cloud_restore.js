// 从私有仓 git 历史里找回「顺序存档 / 自定义顺序 / 设置」
//
// 背景（2026-12-20）：私有仓 dwightchiang/index-fund-data-sync 里
// data/user-state.json 每次推送都是一个 commit，所以旧版本一直都在；
// 但页面上的 cloudPush 上传前**不合并** orderSnaps / order / settings，
// 任何一台「本地比较空」的设备推一次，就会把云端这三项整份盖掉。
//
// 这个脚本只读历史、只写回这三项，清单和分位一个字节都不动。
//
// 用法（token 走环境变量，不要写进命令、不要提交）：
//   $env:GH_TOKEN = "ghp_..."          # 需要该私有仓的 repo 权限
//   node tools/cloud_restore.js                    # 只看历史（dry-run，不写）
//   node tools/cloud_restore.js --apply            # 按历史最优版本写回存档
//   node tools/cloud_restore.js --apply --order    # 顺带恢复自定义顺序
//   node tools/cloud_restore.js --apply --settings # 顺带恢复各项设置
//   node tools/cloud_restore.js --apply --history  # 汇总所有历史版本里的存档（最大恢复）
const fs = require("fs");
const path = require("path");

const DEFAULT_REPO = "dwightchiang/index-fund-data-sync";
const DEFAULT_PATH = "data/user-state.json";

/* ---------- 纯函数：和应用里 mergeSnaps 完全同一套判据 ----------
   同名存档取 at 更新的那个；两边独有的都保留；按 at 倒序。 */
function mergeSnaps(...lists) {
  const map = new Map();
  lists.forEach(list => (Array.isArray(list) ? list : []).forEach(s => {
    if (!s || !s.name) return;
    const old = map.get(s.name);
    if (!old || (s.at || 0) >= (old.at || 0)) map.set(s.name, s);
  }));
  return [...map.values()].sort((x, y) => (y.at || 0) - (x.at || 0));
}

/* 挑「存档最全」的那一版：数量多者胜，并列取 at/时间更新的 */
function pickBestVersion(versions) {
  let best = null;
  (versions || []).forEach(v => {
    const n = (v.snaps || []).length;
    if (!best) { best = v; return; }
    if (n > (best.snaps || []).length) { best = v; return; }
    if (n === (best.snaps || []).length) {
      const a = Math.max(...(v.snaps || []).map(s => s.at || 0), v.at || 0);
      const b = Math.max(...(best.snaps || []).map(s => s.at || 0), best.at || 0);
      if (a > b) best = v;
    }
  });
  return best;
}

/* 汇总所有历史版本里的全部存档（同一名字取最新那份） */
function mergeAllHistory(versions) {
  return mergeSnaps(...(versions || []).map(v => v.snaps || []));
}

/* ---------- 网络部分 ---------- */
const token = () => (process.env.GH_TOKEN || process.env.GITHUB_TOKEN || "").trim();

async function gh(p) {
  const r = await fetch("https://api.github.com" + p, {
    headers: {
      Authorization: "Bearer " + token(),
      Accept: "application/vnd.github+json",
      "User-Agent": "dca-cloud-restore",
    },
  });
  if (r.status === 404) return null;
  if (!r.ok) throw new Error(`GitHub ${r.status}: ${(await r.text()).slice(0, 200)}`);
  return r.json();
}

function b64ToText(b) {
  return Buffer.from(String(b).replace(/\s/g, ""), "base64").toString("utf8");
}

async function readAt(repo, file, ref) {
  const j = await gh(`/repos/${repo}/contents/${file}?ref=${encodeURIComponent(ref)}`);
  if (!j || !j.content) return null;
  try { return JSON.parse(b64ToText(j.content)); } catch { return null; }
}

async function listCommits(repo, file, limit) {
  const out = [];
  for (let page = 1; out.length < limit && page <= 3; page++) {
    const j = await gh(`/repos/${repo}/commits?path=${encodeURIComponent(file)}&per_page=100&page=${page}`);
    if (!j || !j.length) break;
    out.push(...j);
    if (j.length < 100) break;
  }
  return out.slice(0, limit);
}

/* ---------- 命令行 ---------- */
function parseArgs(argv) {
  const a = { apply: false, order: false, settings: false, history: false,
              repo: DEFAULT_REPO, file: DEFAULT_PATH, limit: 60 };
  argv.forEach(x => {
    if (x === "--apply") a.apply = true;
    else if (x === "--order") a.order = true;
    else if (x === "--settings") a.settings = true;
    else if (x === "--history") a.history = true;
    else if (x.startsWith("--repo=")) a.repo = x.slice(7);
    else if (x.startsWith("--file=")) a.file = x.slice(7);
    else if (x.startsWith("--limit=")) a.limit = Math.max(1, Number(x.slice(8)) || 60);
    else if (x === "-h" || x === "--help") { a.help = true; }
    else { console.error(`未知参数：${x}`); process.exit(2); }
  });
  return a;
}

const fmt = ts => {
  if (!ts) return "—";
  const d = new Date(ts);
  const p = n => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
};

async function main() {
  const a = parseArgs(process.argv.slice(2));
  if (a.help) {
    console.log(fs.readFileSync(__filename, "utf8").split("\n").slice(0, 24).join("\n"));
    return 0;
  }
  if (!token()) {
    console.error("没有 token：先设环境变量 GH_TOKEN（PowerShell: $env:GH_TOKEN=\"ghp_…\"）");
    console.error("token 需要该私有仓的 repo 权限；不会写入任何文件，用完可以撤销。");
    return 2;
  }

  console.log(`仓库 ${a.repo} · 文件 ${a.file}\n`);
  const commits = await listCommits(a.repo, a.file, a.limit);
  if (!commits.length) { console.error("这个仓库/路径没有提交历史"); return 1; }
  console.log(`最近 ${commits.length} 次改动（新的在前）：`);

  const versions = [];
  for (const c of commits) {
    const d = await readAt(a.repo, a.file, c.sha);
    if (!d) continue;
    const snaps = Array.isArray(d.orderSnaps) ? d.orderSnaps : [];
    versions.push({
      sha: c.sha.slice(0, 7),
      date: c.commit.committer.date,
      at: d.updatedAt || 0,
      device: d.device || "—",
      snaps,
      order: Array.isArray(d.order) ? d.order : [],
      orderAt: d.orderAt || 0,
      settings: d.settings || null,
      rows: d.rows ? ["l1", "l2", "l3"].reduce((n, s) => n + ((d.rows[s] || []).length), 0) : 0,
    });
  }
  versions.sort((x, y) => new Date(y.date) - new Date(x.date));

  versions.forEach(v => {
    const names = v.snaps.map(s => `${s.name}(${fmt(s.at)})`).join(" / ") || "（空）";
    console.log(`  ${v.sha}  ${fmt(new Date(v.date))}  ${String(v.device).slice(0, 18).padEnd(18)}` +
                `  存档 ${String(v.snaps.length).padStart(2)} 个  ${names}`);
  });

  const best = pickBestVersion(versions);
  const recovered = a.history ? mergeAllHistory(versions) : (best ? best.snaps : []);
  const cur = await readAt(a.repo, a.file, "HEAD");
  if (!cur) { console.error("读不到云端当前版本"); return 1; }

  console.log(`\n云端当前：存档 ${(cur.orderSnaps || []).length} 个 · 顺序 ${(cur.order || []).length} 项 · 设置 ${cur.settings ? "有" : "无"}`);
  console.log(`历史最优：${best ? `${best.sha} ${fmt(new Date(best.date))}（${best.device}）` : "—"} · ` +
              `${a.history ? "全部历史汇总" : "该版本"}能给出 ${recovered.length} 个存档`);
  recovered.forEach(s => console.log(`    · ${s.name}  ${Array.isArray(s.order) ? s.order.length : 0} 项  ${fmt(s.at)}`));

  const next = mergeSnaps(cur.orderSnaps, recovered);
  const added = next.filter(s => !(cur.orderSnaps || []).some(o => o && o.name === s.name));
  console.log(`\n合并后：${next.length} 个存档（新增/恢复 ${added.length} 个：${added.map(s => s.name).join("、") || "无"}）`);

  const takeOrder = a.order && best && (best.orderAt || 0) > (cur.orderAt || 0) && best.order.length;
  if (a.order) {
    console.log(takeOrder
      ? `顺序：云端 ${(cur.order || []).length} 项（${fmt(cur.orderAt)}）→ 用历史 ${best.order.length} 项（${fmt(best.orderAt)}）`
      : `顺序：历史版本不比云端新，保持云端不动`);
  }
  const takeSettings = a.settings && best && best.settings;
  if (a.settings) console.log(takeSettings ? "设置：会用历史版本覆盖云端设置" : "设置：历史版本没有设置，跳过");

  if (!a.apply) {
    console.log("\n这是 dry-run，什么都没写。确认无误后加 --apply 再跑一次。");
    return 0;
  }

  const curMeta = await gh(`/repos/${a.repo}/contents/${a.file}?ref=HEAD`);
  const curSha = curMeta && curMeta.sha;
  const payload = Object.assign({}, cur, { orderSnaps: next, updatedAt: Date.now(),
    device: `${cur.device || "?"}（历史恢复）` });
  if (takeOrder) { payload.order = best.order; payload.orderAt = best.orderAt; }
  if (takeSettings) payload.settings = best.settings;

  if (!curSha) { console.error("拿不到当前文件的 sha，拒绝写入（避免覆盖别人的新提交）"); return 1; }
  const r = await fetch(`https://api.github.com/repos/${a.repo}/contents/${a.file}`, {
    method: "PUT",
    headers: {
      Authorization: "Bearer " + token(),
      Accept: "application/vnd.github+json",
      "Content-Type": "application/json",
      "User-Agent": "dca-cloud-restore",
    },
    body: JSON.stringify({
      message: `chore: 从历史恢复顺序存档（${added.length} 个）`,
      content: Buffer.from(JSON.stringify(payload, null, 1), "utf8").toString("base64"),
      sha: curSha,
    }),
  });
  if (!r.ok) { console.error(`写入失败 GitHub ${r.status}: ${(await r.text()).slice(0, 200)}`); return 1; }
  console.log("\n已写回云端。回到页面点一次「立即同步」，存档就会拉回本机。");
  return 0;
}

module.exports = { mergeSnaps, pickBestVersion, mergeAllHistory };

if (require.main === module) {
  main().then(c => process.exit(c)).catch(e => { console.error("失败：" + (e.message || e)); process.exit(1); });
}
