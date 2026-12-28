#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""每个交易日 11:40 自动导入「最低百分位」CSV（2026-12-26）。

背景
----
用户自己写了个程序，在 D:\\coding\\index-percentage\\data 下每天生成一份估值历史：

    valuation_history_2026-12-26.csv
    timestamp,index_name,PE_value,PE_percentile,PB_value,PB_percentile,
    PS_value,PS_percentile,lowest_metric,lowest_percentile
    2026-12-26T10:43:32+08:00,中证环保,24.59,30.44,1.96,2.27,1.93,9.35,PB,2.27

文件名里的日期就是**交易日当天**的日期。本脚本负责：

    1. 判断今天是不是 A 股交易日（周末/节假日跳过，不导入）
    2. 读 D:\\coding\\index-percentage\\data\\valuation_history_<今天>.csv
    3. 原样把它写成 data/valuation-import.json（含日期 + 原始 CSV 文本）

页面（index.html）的「导入百分比 CSV」部分会读这个 JSON，用现成的
parsePctCsv / applyPctCsv 解析并写进清单的 it.min（最低分位），
和手动选文件导入完全同一套逻辑，只是改成了到点自动触发。

为什么原样转存而不是先解析：
    CSV 的列名、分隔符、BOM、转义引号等解析规则已经由页面的 parsePctCsv
    实现并有测试覆盖（tools/test_pct_csv.js）。这里只做「文件存在 + 表头
    可用」的轻校验，避免两处各写一份解析逻辑、日后改一处漏一处。

用法
----
    python tools/import_valuation_csv.py                 # 交易日 11:40 由计划任务调用
    python tools/import_valuation_csv.py --date 2026-12-25   # 指定日期（回补/测试）
    python tools/import_valuation_csv.py --force         # 跳过交易日判断
    python tools/import_valuation_csv.py --dir "D:\\coding\\index-percentage\\data" --out data/valuation-import.json

只在本地 Windows 上由计划任务跑，不放到 GitHub Actions（数据文件在 D 盘）。
"""
from __future__ import annotations

import argparse
import datetime as dt
import json
import os
import pathlib
import re
import sys

HERE = pathlib.Path(__file__).resolve().parent
ROOT = HERE.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

# ★★★ 2026-12-28 修复：仓库路径末尾带 U+200C，重定向到日志时 Python 用
#     系统 ANSI 码页（GBK）写 stdout，print 输出路径会 UnicodeEncodeError 崩掉。
#     计划任务用 `>> log 2>&1` 正好是重定向场景，必须在启动时把 stdout/stderr
#     改成 utf-8 + replace（与 fetch_baifenwei.py 等同一套修法）。
for _stream in (sys.stdout, sys.stderr):
    try:
        _stream.reconfigure(encoding="utf-8", errors="replace")
    except (AttributeError, OSError, ValueError):
        pass

DEFAULT_DIR = r"D:\coding\index-percentage\data"
DEFAULT_OUT = ROOT / "data" / "valuation-import.json"
FILE_TEMPLATE = "valuation_history_{date}.csv"


def is_trade_date(day: dt.date) -> tuple[bool, str]:
    """判断某天是不是 A 股交易日。复用 dca 里已有的判断（含网络兜底）。

    任何异常都不抛，降级成「按工作日判断」，避免因为行情接口抖动
    把一个正常交易日的导入给跳过。
    """
    try:
        from dca.sources.eastmoney import is_trade_date as _chk

        return _chk(day)
    except Exception as exc:  # noqa: BLE001
        wd = "周末" if day.weekday() >= 5 else "工作日"
        return (day.weekday() < 5, f"交易日历接口不可用（{exc}），按{wd}判断")


def read_csv_text(path: pathlib.Path) -> str:
    """读 CSV 文本。优先 UTF-8（含 BOM），失败退回 GBK（同花顺导出常是 GBK）。"""
    data = path.read_bytes()
    for enc in ("utf-8-sig", "utf-8", "gbk"):
        try:
            return data.decode(enc)
        except UnicodeDecodeError:
            continue
    return data.decode("utf-8", errors="replace")


def _norm(header_cell: str) -> str:
    """表头名归一化：小写并去掉空格/下划线/连字符，与页面 parsePctCsv 的口径一致。"""
    return re.sub(r"[-_\s]", "", header_cell.strip().lower())


def validate_header(text: str) -> tuple[bool, str]:
    """轻校验：表头里必须有 index_name 和 lowest_percentile 两列。"""
    first = ""
    for line in text.splitlines():
        if line.strip():
            first = line
            break
    if not first:
        return False, "CSV 是空的"
    header = [_norm(h) for h in first.split(",")]
    if "indexname" not in header:
        return False, "表头缺少 index_name 列"
    if "lowestpercentile" not in header:
        return False, "表头缺少 lowest_percentile 列"
    return True, "ok"


def count_rows(text: str) -> int:
    """数一下有效数据行（至少能解析出一个 lowest_percentile）。"""
    lines = [ln for ln in text.splitlines() if ln.strip()]
    if len(lines) < 2:
        return 0
    header = [_norm(h) for h in lines[0].split(",")]
    idx = header.index("lowestpercentile") if "lowestpercentile" in header else -1
    if idx < 0:
        return 0
    n = 0
    for line in lines[1:]:
        parts = line.split(",")
        if idx < len(parts):
            try:
                float(parts[idx].strip())
                n += 1
            except ValueError:
                continue
    return n


def build_payload(day: dt.date, directory: pathlib.Path) -> dict:
    """读指定日期的 CSV，组装页面要用的 JSON。文件不存在时抛 FileNotFoundError。"""
    fname = FILE_TEMPLATE.format(date=day.isoformat())
    path = pathlib.Path(directory) / fname
    if not path.is_file():
        raise FileNotFoundError(f"找不到文件：{path}")
    text = read_csv_text(path)
    ok, why = validate_header(text)
    if not ok:
        raise ValueError(f"{fname} 校验失败：{why}")
    rows = count_rows(text)
    if rows <= 0:
        raise ValueError(f"{fname} 没有解析出任何最低分位数据")
    return {
        "date": day.isoformat(),
        "file": fname,
        "source": str(directory),
        "generated_at": dt.datetime.now().strftime("%Y-%m-%d %H:%M:%S"),
        "rows": rows,
        "csv": text,
    }


def write_json_atomic(path: pathlib.Path, payload: dict) -> None:
    """先写临时文件再替换，避免页面读到写了一半的 JSON。"""
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(path.suffix + ".tmp")
    tmp.write_text(json.dumps(payload, ensure_ascii=False, indent=1), encoding="utf-8")
    os.replace(tmp, path)


def main() -> int:
    ap = argparse.ArgumentParser(description="自动导入估值历史 CSV 的最低分位")
    ap.add_argument("--date", default="", help="目标日期 YYYY-MM-DD，默认今天")
    ap.add_argument("--dir", default=DEFAULT_DIR, help=f"CSV 目录，默认 {DEFAULT_DIR}")
    ap.add_argument("--out", default=str(DEFAULT_OUT), help="输出 JSON 路径")
    ap.add_argument("--force", action="store_true", help="跳过交易日判断（回补用）")
    args = ap.parse_args()

    if args.date:
        try:
            day = dt.date.fromisoformat(args.date)
        except ValueError:
            print(f"[FAIL] 日期格式不对：{args.date}（要 YYYY-MM-DD）")
            return 2
    else:
        day = dt.date.today()

    if not args.force:
        trade, why = is_trade_date(day)
        if not trade:
            print(f"[skip] {day.isoformat()} 不是交易日（{why}），不导入")
            return 0

    try:
        payload = build_payload(day, pathlib.Path(args.dir))
    except FileNotFoundError as exc:
        print(f"[FAIL] {exc}")
        return 1
    except ValueError as exc:
        print(f"[FAIL] {exc}")
        return 1

    try:
        write_json_atomic(pathlib.Path(args.out), payload)
    except OSError as exc:
        print(f"[FAIL] 写入 {args.out} 失败：{exc}")
        return 1

    print(f"[OK] 已导入 {payload['date']} 的 {payload['rows']} 个指数最低分位"
          f"（{payload['file']} → {args.out}）")
    return 0


if __name__ == "__main__":
    sys.exit(main())
