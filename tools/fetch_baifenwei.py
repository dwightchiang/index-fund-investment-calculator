#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""从 baifenwei.com 拉恒生科技指数的 PE / PB / PS 近 10 年百分位，取最低值。

数据来源：https://baifenwei.com/index/hstech/
  页面是服务端渲染，数据直接内嵌在 HTML 的 JSON 数组里（约 327 条历史）：
      [{"date":"2026-12-04","pe_pct":1.5,"pb_pct":0.3,"ps_pct":0.1,"point":3469.14}, ...]
  最后一根就是当天的估值数据。

  ★ 为什么解析 JSON 而不是用正则抓 HTML 文字：
    HTML 里的「近 10 年百分位 1.5%」会随模板改版而失效，
    而那段 JSON 是画图表的数据源，结构更稳定；
    而且它带 date 字段，可以校验「数据是不是今天的」。
  正则只作为兜底（万一 JSON 取不到）。

输出：data/baifenwei.json
    {
      "updated": "...",
      "source": "baifenwei.com/index/hstech",
      "items": {
        "HSTECH": {
          "name": "恒生科技",
          "date": "2026-12-04",
          "pe": 16.33, "pe_pct": 1.5,
          "pb": 1.76,  "pb_pct": 0.3,
          "ps": 1.16,  "ps_pct": 0.1,
          "min_pct": 0.1,          ← 三个里最低的，定投公式用这个
          "min_which": "PS",
          "point": 3469.14
        }
      }
    }

用法：
    python tools/fetch_baifenwei.py
    python tools/fetch_baifenwei.py --report     # 只打印
只用标准库，GitHub Actions 里免安装依赖。
"""
from __future__ import annotations

import argparse
import datetime as dt
import json
import pathlib
import re
import sys
import time
import urllib.error
import urllib.request

# Windows 控制台默认 GBK，打印中文/符号会炸
try:
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    sys.stderr.reconfigure(encoding="utf-8", errors="replace")
except Exception:  # noqa: BLE001
    pass

HERE = pathlib.Path(__file__).resolve().parent
ROOT = HERE.parent
OUT = ROOT / "data" / "baifenwei.json"

UA = {
    "User-Agent": ("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
                   "(KHTML, like Gecko) Chrome/120.0 Safari/537.36"),
    "Accept": "text/html,application/xhtml+xml,*/*",
    "Accept-Language": "zh-CN,zh;q=0.9",
    "Referer": "https://baifenwei.com/",
}

# 要抓的指数：页面 slug → (显示名, 代码)
TARGETS = {
    "hstech": ("恒生科技", "HSTECH"),
}

# ============================================================================
# 蛋卷（雪球）估值源 —— 2026-12-10 新增
# ----------------------------------------------------------------------------
# 用户要求：「https://danjuanfunds.com/dj-valuation-table-detail/HKHSTECH
#           暂时获取雪球的数据吧，PE百分位和PB百分位应该是日更，
#           只是没有PS百分位」
#
# 实测（2026-12-10 12:20）：
#   GET https://danjuanfunds.com/djapi/index_eva/detail/HKHSTECH
#   {
#     "index_code": "HKHSTECH", "name": "恒生科技",
#     "pe": 17.0012, "pb": 1.9745,
#     "pe_percentile": 0.0239,      ← 注意是**小数**，2.39%
#     "pb_percentile": 0.0246,
#     "ts": 1796745600000,          ← 2026-12-09（每天更新）
#     "date": "12-09"
#   }
#
# 和 baifenwei 的区别：
#   baifenwei  周更，但给 PE/PB/PS **三个**分位
#   蛋卷        日更，只给 PE/PB 两个分位（没有 PS）
#
# 策略：**优先用蛋卷**（日更，更适合定投决策）；蛋卷失败再退回 baifenwei。
#       两者都没有 PS 时，min_pct 就是 min(pe_pct, pb_pct)。
# ============================================================================
DANJUAN_TARGETS = {
    # 我们内部的 code → 蛋卷的 index_code
    "HSTECH": "HKHSTECH",
}

# 2026-12-22: True = 旧的蛋卷覆盖逻辑（代码保留）；当前 False = 恒生科技只用 baifenwei
DJ_OVERRIDE_ENABLED = False


def fetch_danjuan(index_code: str, retries: int = 3) -> dict:
    """拉蛋卷估值。返回 {pe, pb, pe_pct, pb_pct, date} 或 {}。"""
    url = f"https://danjuanfunds.com/djapi/index_eva/detail/{index_code}"
    headers = {
        "User-Agent": ("Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
                       "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0"),
        "Referer": "https://danjuanfunds.com/",
    }
    last = None
    for _ in range(retries):
        try:
            req = urllib.request.Request(url, headers=headers)
            body = urllib.request.urlopen(req, timeout=20).read().decode(
                "utf-8", "ignore")
            j = json.loads(body)
            d = j.get("data") or {}
            if not d or d.get("pe") is None:
                last = ValueError("蛋卷无 data")
                time.sleep(1.5)
                continue

            def pct100(v):
                """蛋卷给的是 0.0239 这种小数，转成 2.39（百分数）。"""
                if v is None:
                    return None
                try:
                    f = float(v)
                except (TypeError, ValueError):
                    return None
                # 小于 1.5 的一律当小数（分位不可能是 0.5% 以下还带百分号）
                return round(f * 100, 2) if abs(f) <= 1.5 else round(f, 2)

            out = {
                "pe": d.get("pe"),
                "pb": d.get("pb"),
                "pe_pct": pct100(d.get("pe_percentile")),
                "pb_pct": pct100(d.get("pb_percentile")),
                "date": "",
                "src": url,
                "source": "danjuan",
            }
            ts = d.get("ts")
            if isinstance(ts, (int, float)) and ts > 1e12:
                dtm = dt.datetime.fromtimestamp(ts / 1000)
                out["date"] = dtm.strftime("%Y-%m-%d")
            elif d.get("date"):
                # 蛋卷还可能只给 "12-09" 这种
                md = str(d["date"])
                if re.fullmatch(r"\d{2}-\d{2}", md):
                    out["date"] = f"{dt.date.today().year}-{md}"
                else:
                    out["date"] = md
            if out["pe_pct"] is not None or out["pb_pct"] is not None:
                return out
            last = ValueError("蛋卷分位为空")
        except Exception as exc:          # noqa: BLE001
            last = exc
        time.sleep(1.5)
    if last:
        print(f"  [蛋卷] {index_code} 失败：{type(last).__name__}")
    return {}



def fetch(url: str, retries: int = 3) -> str:
    last = None
    for i in range(retries):
        try:
            req = urllib.request.Request(url, headers=UA)
            with urllib.request.urlopen(req, timeout=30) as r:
                return r.read().decode("utf-8", "ignore")
        except Exception as exc:  # noqa: BLE001
            last = exc
            time.sleep(1.5 * (i + 1))
    raise RuntimeError(f"{url} 失败: {last}")


def parse_history(body: str):
    """从 HTML 里抠出内嵌的百分位历史 JSON 数组。

    做法：找到第一个含 "pe_pct" 的位置，向前找回最近的 '[',
    再向后做括号配对找到对应的 ']'，然后按 JSON 解析。
    （比正则可靠：数组里可能有嵌套对象/数字格式差异）
    """
    i = body.find('"pe_pct"')
    if i < 0:
        return None
    start = body.rfind("[", 0, i)
    if start < 0:
        return None
    depth = 0
    end = -1
    for k in range(start, len(body)):
        ch = body[k]
        if ch == "[":
            depth += 1
        elif ch == "]":
            depth -= 1
            if depth == 0:
                end = k + 1
                break
    if end < 0:
        return None
    try:
        arr = json.loads(body[start:end])
    except Exception:  # noqa: BLE001
        return None
    return arr if isinstance(arr, list) and arr else None


def parse_current_values(body: str) -> dict:
    """兜底：从 HTML 文字里抠当前的 PE/PB/PS 数值。

    结构形如：
        PE · 市盈率 极冷 16.33 近 10 年百分位 1.5%
        PB · 市净率 极冷 1.76 近 10 年百分位 0.3%
        PS · 市销率 极冷 1.16 近 10 年百分位 0.1%
    """
    plain = re.sub(r"<[^>]+>", " ", body)
    plain = re.sub(r"\s+", " ", plain)
    out = {}
    for key, label in (("pe", "市盈率"), ("pb", "市净率"), ("ps", "市销率")):
        m = re.search(
            rf"{key.upper()}\s*·\s*{label}.*?([\d.]+)\s*近\s*10\s*年百分位\s*([\d.]+)\s*%",
            plain, re.S)
        if m:
            try:
                out[key] = float(m.group(1))
                out[key + "_pct"] = float(m.group(2))
            except ValueError:
                pass
    # 数据日期
    m = re.search(r"估值数据日[：:]\s*(\d{4}-\d{2}-\d{2})", plain)
    if m:
        out["date"] = m.group(1)
    m = re.search(r"估值日收盘点位[：:]\s*([\d.]+)", plain)
    if m:
        out["point"] = float(m.group(1))
    return out


def build_item(slug: str, name: str, code: str) -> dict:
    url = f"https://baifenwei.com/index/{slug}/"
    body = fetch(url)

    item: dict = {"name": name, "code": code, "src": url}

    # ★★★ 2026-12-22（用户）：恒生科技的分位以 baifenwei 为准（PE/PB/PS 三者取最低）。
    #   雪球（蛋卷）的数据暂时不显示，但代码保留：把 DJ_OVERRIDE_ENABLED 改回 True
    #   就恢复原来的「蛋卷覆盖 PE/PB、baifenwei 只补 PS」行为。
    dj = {}
    dj_code = DANJUAN_TARGETS.get(code)
    if DJ_OVERRIDE_ENABLED:
        dj = fetch_danjuan(dj_code) if dj_code else {}
        if dj:
            for k in ("pe", "pb", "pe_pct", "pb_pct", "date"):
                if dj.get(k) is not None:
                    item[k] = dj[k]
            item["dj_src"] = dj.get("src")
            item["dj_date"] = dj.get("date")
            print(f"  [蛋卷] {dj_code} ✓ {dj.get('date')} "
                  f"PE {dj.get('pe')}({dj.get('pe_pct')}%) "
                  f"PB {dj.get('pb')}({dj.get('pb_pct')}%)")

    # 蛋卷已经给过的字段，后面 baifenwei 不许覆盖（日更数据优先）
    dj_owned = set(k for k in ("pe", "pb", "pe_pct", "pb_pct", "date")
                   if dj.get(k) is not None) if DJ_OVERRIDE_ENABLED else set()

    hist = parse_history(body)
    if hist:
        last = hist[-1]
        if "date" not in dj_owned:
            item["date"] = str(last.get("date") or "")
        for k in ("pe_pct", "pb_pct", "ps_pct"):
            v = last.get(k)
            if isinstance(v, (int, float)) and k not in dj_owned:
                item[k] = round(float(v), 2)
        if isinstance(last.get("point"), (int, float)):
            item["point"] = float(last["point"])
        item["hist_n"] = len(hist)
        # 校验：历史数组是否只增不减（看最后两条日期顺序）
        if len(hist) >= 2:
            item["prev_date"] = str(hist[-2].get("date") or "")

    # 兜底/补充：HTML 里的当前 PE/PB/PS 绝对值
    cur = parse_current_values(body)
    for k in ("pe", "pb", "ps"):
        if k in cur and k not in dj_owned:
            item[k] = cur[k]

    # ★★★ 2026-12-10 修复：日期要取「历史序列」和「当前值」里较新的那个
    #
    #   实测现象（这就是恒生科技一直显示「分位(旧12-08)」的原因）：
    #     hist[-1].date  = "2026-12-08"   ← 历史数组最后一条
    #     cur.date       = "2026-12-09"   ← 页面顶部「当前值」的日期（更新）
    #   原逻辑只在 hist 完全没有日期时才用 cur.date，于是永远取到 12-08，
    #   而页面要求「已更新到最近一个已收盘交易日」→ 判定不新鲜 → 显示输入框。
    #
    #   实际上 baifenwei 的历史数组是**按周采样**的（12-02、12-08…），
    #   而顶部当前值是每日更新的，后者才是「这份数据代表哪一天」。
    hist_date = str(item.get("date") or "")
    cur_date = str(cur.get("date") or "")
    if "date" in dj_owned:
        # 蛋卷（日更）已经给了日期 → 直接采用，不再和 baifenwei 比
        item["date"] = str(dj["date"])
        item["date_from"] = "danjuan"
    elif cur_date and (not hist_date or cur_date > hist_date):
        item["date"] = cur_date
        item["date_from"] = "current"      # 记录来源，便于排查
    elif hist_date:
        item["date"] = hist_date
        item["date_from"] = "history"
    if "point" not in item and cur.get("point"):
        item["point"] = cur["point"]
    # HTML 兜底的百分位（JSON 没拿到时才用）
    for k in ("pe_pct", "pb_pct", "ps_pct"):
        if k not in item and k in cur:
            item[k] = cur[k]

    # ★★★ 2026-12-10 用户要求：**不要 baifenwei 的 PS 分位了**，只用蛋卷的 PE/PB。
    #
    #   原话：「不要 baifenwei 的 PS 百分位数据了，只要蛋卷的两个数据，
    #          取较小的那个，或者留一个切换开关」
    #
    #   理由：baifenwei 是周更的，混进来一个「一周前」的 PS 分位，
    #   会让 min_pct 忽高忽低 —— 而蛋卷的 PE/PB 是日更的、时点一致，
    #   两者取较小才是有意义的"最低分位"。
    #
    #   pct_mode 说明（写进 JSON，页面可以据此切换展示）：
    #     "danjuan"  → 只用蛋卷 PE/PB（默认）
    #     "all"      → PE/PB/PS 三者取最低（旧行为，保留兼容）
    pcts = {}
    mode = (item.get("pct_mode") or "all").lower()
    keys = ("pe_pct", "pb_pct") if mode != "all" else ("pe_pct", "pb_pct", "ps_pct")
    for key in keys:
        if isinstance(item.get(key), (int, float)):
            pcts[key[:2].upper()] = item[key]
    if not pcts:
        # 蛋卷失败时退回旧行为（至少有数可用）
        mode = "all"
        item["pct_mode"] = "all"
        for key in ("pe_pct", "pb_pct", "ps_pct"):
            if isinstance(item.get(key), (int, float)):
                pcts[key[:2].upper()] = item[key]
    else:
        item["pct_mode"] = mode
    if pcts:
        which = min(pcts, key=lambda x: pcts[x])
        item["min_pct"] = round(pcts[which], 2)
        item["min_which"] = which
        item["pcts"] = pcts
    return item


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default=str(OUT))
    ap.add_argument("--report", action="store_true", help="只打印，不写文件")
    ap.add_argument("--slugs", default="", help="只跑这几个 slug，逗号分隔")
    args = ap.parse_args()

    slugs = ([s.strip() for s in args.slugs.split(",") if s.strip()]
             if args.slugs else list(TARGETS.keys()))

    items: dict[str, dict] = {}
    fails: list[str] = []

    for slug in slugs:
        name, code = TARGETS.get(slug, (slug, slug.upper()))
        try:
            it = build_item(slug, name, code)
        except Exception as exc:  # noqa: BLE001
            print(f"  {code:8} ✗ {exc}", flush=True)
            fails.append(code)
            continue
        if "min_pct" not in it:
            print(f"  {code:8} ✗ 三个百分位都没解析出来", flush=True)
            fails.append(code)
            continue
        items[code] = it
        print(f"  {code:8} ✓ {it.get('date','?')}  "
              f"PE {it.get('pe','?')}({it.get('pe_pct','?')}%)  "
              f"PB {it.get('pb','?')}({it.get('pb_pct','?')}%)  "
              f"PS {it.get('ps','?')}({it.get('ps_pct','?')}%)  "
              f"→ 最低 {it['min_pct']}%（{it['min_which']}）", flush=True)

    now_iso = dt.datetime.now(
        dt.timezone(dt.timedelta(hours=8))).isoformat(timespec="seconds")
    out = {
        "updated": now_iso,
        "source": "baifenwei.com（PE/PB/PS 近 10 年百分位）",
        "basis": "min_pct = min(pe_pct, pb_pct, ps_pct)，定投公式用它当「最低分位」",
        "items": items,
        "missing": fails,
    }
    # ★ 2026-12-21（用户要求）：记下「每次抓取的时间 + 源站数据日期」，
    # 方便连续看几天，确认 baifenwei 到底是不是每个交易日都更新。
    # 每次抓到的新数据日期变了，就在 logs/fetch-baifenwei.jsonl 里追加一行。
    try:
        _hist = pathlib.Path(ROOT) / "logs" / "fetch-baifenwei.jsonl"
        _hist.parent.mkdir(parents=True, exist_ok=True)
        _last = None
        if _hist.exists():
            _lines = [x for x in _hist.read_text(encoding="utf-8").splitlines() if x.strip()]
            if _lines:
                _last = json.loads(_lines[-1]).get("date")
        _now_date = (items.get("HSTECH") or {}).get("date") or ""
        # 记录每一次抓取（包括校对那一次），连续看几天就能判断它是不是每天更新
        _rec = {"at": now_iso, "date": _now_date, "code": "HSTECH"}
        with _hist.open("a", encoding="utf-8") as _f:
            _f.write(json.dumps(_rec, ensure_ascii=False) + "\n")
        out["last_fetch"] = dict(_rec, changed=(_now_date != _last))
    except Exception as _exc:  # noqa: BLE001
        print(f"[warn] 写抓取记录失败：{_exc}")

    if args.report:
        print(json.dumps(out, ensure_ascii=False, indent=1))
        return 0 if items else 1

    out_path = pathlib.Path(args.out)
    # ★ 2026-12-21：同一天第二次跑只做校对 —— 数据没变就不写文件，
    # Actions 里也就不会产生一次空提交（用户要求「第二次和第一次相同则不用更新」）。
    try:
        old = json.loads(out_path.read_text(encoding="utf-8"))
        if old.get("items") == out.get("items"):
            print("数据没变，不写文件")
            return 0 if items else 1
    except Exception:
        pass

    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(out, ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"\n已写入 {out_path}（成功 {len(items)}/{len(slugs)}）")
    return 0 if items else 1


if __name__ == "__main__":
    sys.exit(main())
