"""东方财富分红送配，按除权日选取实施方案，匹配巨潮实施公告原件。"""

import json
import re
import time
import warnings
from datetime import date
from decimal import Decimal
from pathlib import Path
from urllib.parse import urlencode
from urllib.request import Request, urlopen

_EAST = "https://datacenter-web.eastmoney.com/api/data/v1/get"
_CNINFO = "https://www.cninfo.com.cn/new"
_FIELDS = (
    "SECURITY_CODE,BONUS_IT_RATIO,BONUS_RATIO,IT_RATIO,PRETAX_BONUS_RMB,"
    "EQUITY_RECORD_DATE,EX_DIVIDEND_DATE,REPORT_DATE,ASSIGN_PROGRESS,"
    "IMPL_PLAN_PROFILE,NOTICE_DATE"
)

# 东方财富分红送配表有时遗漏特别和临时股息。逐笔核对以下原始公告，
# 只有上游缺少该事件时才补入。列为代码、报告期、公告日、登记日、除息及发放日、
# 人民币税前每股现金、巨潮公告 ID。除息日在行情日之后时仍需由调用方排除。
_SUPPLEMENTS = (
    ("600938", "2021-12-31", "2022-07-08", "2022-07-14", "2022-07-15", 1.00699, "1213984602"),
    ("300770", "2024年特别", "2024-11-19", "2024-11-25", "2024-11-26", 1.31, "1221766885"),
    ("600971", "2024年临时", "2025-01-15", "2025-01-21", "2025-01-22", 0.2, "1222330950"),
    ("600282", "2026年临时", "2026-12-09", "2026-12-14", "2026-12-15", 0.06, "1225714122"),
)


def _read(url, form=None):
    headers = {
        "User-Agent": "Mozilla/5.0",
        "Referer": "https://www.cninfo.com.cn/"
        if url.startswith(_CNINFO)
        else "https://data.eastmoney.com/yjfp/",
    }
    req = Request(url, data=urlencode(form).encode() if form else None, headers=headers)
    for attempt in range(3):
        try:
            with urlopen(req, timeout=15) as response:
                return json.load(response, parse_float=Decimal)
        except (OSError, ValueError):
            if attempt == 2:
                raise
            time.sleep(attempt + 1)


def _rows(codes, since):
    query = f"(EX_DIVIDEND_DATE>='{since}')"
    if codes:
        query += "(SECURITY_CODE in (" + ",".join(f'"{c}"' for c in codes) + "))"
    params = dict(
        reportName="RPT_SHAREBONUS_DET",
        columns=_FIELDS,
        filter=query,
        pageSize=500,
        source="WEB",
        client="WEB",
        sortTypes="-1,1,-1",
        sortColumns="EX_DIVIDEND_DATE,SECURITY_CODE,REPORT_DATE",
    )
    page, total, seen = 1, None, set()
    while True:
        data = _read(_EAST + "?" + urlencode(dict(params, pageNumber=page)))
        result = data.get("result")
        if not result or not data.get("success"):
            raise ValueError(f"东方财富未返回分红记录，{data.get('message')}")
        if total is None:
            total = result["count"]
        if total != result["count"] or not result["data"]:
            raise ValueError("分红分页数量发生变化或缺失，请稍后重试")
        for row in result["data"]:
            # 同一除权日可以分配两个不同报告期的利润，如 002043 在 2026-06-01。
            key = row["SECURITY_CODE"], row["EX_DIVIDEND_DATE"], row["REPORT_DATE"]
            if key in seen or (codes and key[0] not in codes):
                raise ValueError(f"分红分页重复或代码范围异常 {key}")
            seen.add(key)
            yield row
        if page == result["pages"]:
            break
        page += 1
    if len(seen) != total:
        raise ValueError(f"分红行数与源站不符 {len(seen)} / {total}")


def _parse(row):
    code = row["SECURITY_CODE"]
    ex, record, period, notice = (
        date.fromisoformat(row[f][:10]).isoformat()
        for f in ("EX_DIVIDEND_DATE", "EQUITY_RECORD_DATE", "REPORT_DATE", "NOTICE_DATE")
    )
    if row["ASSIGN_PROGRESS"] != "实施分配" or not notice <= record < ex:
        raise ValueError(f"{code} 分配进度或日期异常 {ex}")
    cash, bonus, gift, transfer = (
        Decimal(str(row[f] or 0))
        for f in ("PRETAX_BONUS_RMB", "BONUS_IT_RATIO", "BONUS_RATIO", "IT_RATIO")
    )
    if min(cash, bonus, gift, transfer) < 0 or not cash + bonus or bonus != gift + transfer:
        raise ValueError(f"{code} 现金或送转字段异常 {ex}")
    plan = re.search(r"派([\d.]+)元", row["IMPL_PLAN_PROFILE"] or "")
    if (Decimal(plan[1]) if plan else 0) != cash:
        raise ValueError(f"{code} 现金字段与实施方案不符，请核验公告 {ex}")
    return dict(
        exDate=ex,
        recordDate=record,
        period=period,
        noticeDate=notice,
        cash=float(cash / 10),
        bonus=float(bonus / 10),
        payDate=None,
        source=f"https://data.eastmoney.com/yjfp/detail/{code}.html",
    )


def _lookup(needed):
    """仅查缺少的实施公告链接。按证券代码、公告日、标题匹配，不推断派息日。"""
    companies = _read(_CNINFO + "/data/szse_stock.json")["stockList"]
    wanted = sorted({code for code, _ in needed})
    by_id = {x["orgId"]: x["code"] for x in companies if x["code"] in wanted}
    ids = list(by_id)
    found = {}
    for start in range(0, len(ids), 25):
        group = ids[start : start + 25]
        stock = ";".join(f"{by_id[i]},{i}" for i in group)
        dates = [d for c, d in needed if c in {by_id[i] for i in group}]
        form = dict(
            pageSize=30,
            column="szse",
            tabName="fulltext",
            stock=stock,
            seDate=f"{min(dates)}~{max(dates)}",
            searchkey="实施公告",
            isHLtitle="true",
        )
        for page in range(1, 101):
            result = _read(_CNINFO + "/hisAnnouncement/query", dict(form, pageNum=page))
            for item in result["announcements"] or []:
                title = re.sub(r"<[^>]+>|\s", "", item["announcementTitle"])
                if not re.search(r"(分派|派发|派息|分配|分红)实施公告(?:\d{4}-\d{2}-\d{2})?$", title):
                    continue
                path = re.fullmatch(r"finalpage/([0-9-]{10})/(\d+)\.PDF", item["adjunctUrl"], re.I)
                if path and (by_id.get(item["orgId"]), path[1]) in needed:
                    key = by_id[item["orgId"]], path[1]
                    found.setdefault(key, set()).add(path[2])
            if page * 30 >= result["totalAnnouncement"]:
                break
    return {key: next(iter(values)) for key, values in found.items() if len(values) == 1}


def _link(day, doc):
    return f"https://static.cninfo.com.cn/finalpage/{day}/{doc}.PDF"


def get_dividends(codes: list[str], since: str) -> dict[str, list[dict]]:
    """含起始日。返回税前每股现金、每股送转数，调用方按行情日截断未来除息。"""
    since = date.fromisoformat(since).isoformat()
    codes = list(dict.fromkeys(codes))
    if any(not re.fullmatch("[0-9]{6}", c) for c in codes):
        raise ValueError("需使用六位数字股票代码")
    result = {c: [] for c in codes}
    for start in range(0, len(codes), 50):
        for row in _rows(codes[start : start + 50], since):
            result[row["SECURITY_CODE"]].append(_parse(row))
    for code, period, notice, record, ex, cash, doc in _SUPPLEMENTS:
        if code not in result or ex < since:
            continue
        same_day = [x for x in result[code] if x["exDate"] == ex]
        if same_day:
            if len(same_day) != 1 or same_day[0]["cash"] != cash or same_day[0]["bonus"]:
                raise ValueError(f"{code} {ex} 与已核验的特别或临时分红不符")
            continue
        source = _link(notice, doc)
        result[code].append(
            dict(
                period=period,
                noticeDate=notice,
                recordDate=record,
                exDate=ex,
                payDate=ex,
                cash=cash,
                bonus=0,
                source=source,
                announcement=source,
            )
        )
    # 索引仅保存历史公告 ID，不保存金额。增量查询失败时保留东方财富逐股来源。
    index = json.loads(Path(__file__).with_name("dividend_sources.json").read_text(encoding="utf-8"))
    ids = {(c, d): doc for c, rows in index.items() for d, doc in rows.items()}
    missing = {
        (c, e["noticeDate"])
        for c, rows in result.items()
        for e in rows
        if not (c == "920599" and e["noticeDate"] < "2021-11-15")
    } - ids.keys()
    if missing:
        try:
            ids.update(_lookup(missing))
        except (OSError, ValueError, KeyError, TypeError) as exc:
            warnings.warn(f"巨潮公告链接增量查询失败，将使用东方财富明细页。{exc}")
    for code, rows in result.items():
        for event in rows:
            notice = event["noticeDate"]
            if doc := ids.get((code, notice)):
                event["announcement"] = _link(notice, doc)
        rows.sort(key=lambda e: (e["exDate"], e["cash"]), reverse=True)
    return result
