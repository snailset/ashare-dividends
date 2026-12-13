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
    ("600519", "2022年特别", "2022-12-21", "2022-12-26", "2022-12-27", 21.91, "1215407396"),
    ("600519", "2023年特别", "2023-12-14", "2023-12-19", "2023-12-20", 19.106, "1218606528"),
    ("002508", "2024年特别", "2024-01-03", "2024-01-09", "2024-01-10", 0.5, "1218790856"),
    ("300760", "2024年第二次中期", "2024-10-30", "2024-11-06", "2024-11-07", 1.65, "1221571865"),
    ("000538", "2024年特别", "2024-11-19", "2024-11-22", "2024-11-25", 1.213, "1221767436"),
    ("300770", "2024年特别", "2024-11-19", "2024-11-25", "2024-11-26", 1.31, "1221766885"),
    ("601985", "2024年临时", "2024-11-25", "2024-11-29", "2024-12-02", 0.02, "1221831318"),
    ("002001", "2025年特别", "2025-01-15", "2025-01-21", "2025-01-22", 0.2, "1222332765"),
    ("600971", "2024年临时", "2025-01-15", "2025-01-21", "2025-01-22", 0.2, "1222330950"),
    ("300750", "2024年特别", "2025-01-17", "2025-01-23", "2025-01-24", 1.23, "1222366609"),
    ("300760", "2025年第二次中期", "2025-08-28", "2025-09-04", "2025-09-05", 1.31, "1224604252"),
    ("000538", "2025年特别", "2025-09-17", "2025-09-23", "2025-09-24", 1.019, "1224663922"),
    ("600219", "2025年临时", "2025-12-05", "2025-12-11", "2025-12-12", 0.2584, "1224850617"),
    ("000538", "2026年特别", "2026-09-17", "2026-09-23", "2026-09-24", 1.038, "1225567703"),
    ("600282", "2026年临时", "2026-12-09", "2026-12-14", "2026-12-15", 0.06, "1225714122"),
)


# 以实施公告为准。宝丰能源差异化分红按无限售、中小股东口径，其余差异采用公告合计。
# 键为代码和除权日，值为已知的原始每股值、公告税前每股值、巨潮公告 ID。
_ADJUSTMENTS = {
    ("600188", "2021-07-23"): (0.6, 1.0, "1210483961"),
    ("600188", "2022-07-14"): (1.6, 2.0, "1213984600"),
    ("600188", "2023-07-17"): (3.07, 4.3, "1217254673"),
    ("600989", "2021-05-20"): (0.26472, 0.32091, "1209953094"),
    ("600989", "2022-05-12"): (0.2648, 0.3210, "1213274374"),
    ("600989", "2022-12-27"): (0.1216, 0.1841, "1215408119"),
    ("600989", "2024-07-24"): (0.28, 0.3158, "1220664181"),
    ("600989", "2025-05-13"): (0.4099932, 0.4598, "1223476469"),
    ("600989", "2026-04-28"): (0.42, 0.4921, "1225136155"),
    ("300750", "2024-04-30"): (2.011, 5.028, "1219767154"),
    ("600007", "2024-06-24"): (0.8, 1.3, "1220377252"),
    ("600803", "2024-08-01"): (0.66, 0.91, "1220731024"),
    ("600803", "2025-07-22"): (0.81, 1.03, "1224176257"),
    ("601898", "2024-08-20"): (0.442, 0.555, "1220848913"),
}


# 实施公告中已核实的普通 A 股红利发放日，以 PDF 编号关联，未知时前端仅估计月份。
_PAY_DATES = {
    "1225712132": "2026-12-14",
    "1225714122": "2026-12-15",
    "1225715863": "2026-12-16",
    "1225716614": "2026-12-16",
    "1225718384": "2026-12-18",
    "1225720858": "2026-12-18",
}

# 同力股份在新三板时的三份公告按旧代码 834599 发布，使用东方财富公告存档。
_TONGLI_ARCHIVE = {
    "2020-05-19": "AN202005191379953118",
    "2020-09-09": "AN202009091409692746",
    "2021-05-06": "AN202105061490083276",
}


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
    cash_per_share = float(cash / 10)
    source = f"https://data.eastmoney.com/yjfp/detail/{code}.html"
    if correction := _ADJUSTMENTS.get((code, ex)):
        known, actual, doc = correction
        if cash_per_share not in (known, actual):
            raise ValueError(f"{code} {ex} 分配数据发生变化，请核对公告")
        cash_per_share = actual
        source = _link(notice, doc)
    return dict(
        exDate=ex,
        recordDate=record,
        period=period,
        noticeDate=notice,
        cash=cash_per_share,
        bonus=float(bonus / 10),
        payDate=None,
        source=source,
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
                if not re.search(
                    r"(分派|派发|派息|分配|分红|现金红利|转增股本)(?:A股|（A股）)?实施的?公告(?:\d{4}-\d{2}-\d{2}|（临[\d-]+）)?$",
                    title,
                ):
                    continue
                path = re.fullmatch(r"finalpage/([0-9-]{10})/(\d+)\.PDF", item["adjunctUrl"], re.I)
                if path and (by_id.get(item["orgId"]), path[1]) in needed:
                    key = by_id[item["orgId"]], path[1]
                    found.setdefault(key, set()).add(
                        path[2] + (".pdf" if item["adjunctUrl"].endswith(".pdf") else "")
                    )
            if page * 30 >= result["totalAnnouncement"]:
                break
    return {key: next(iter(values)) for key, values in found.items() if len(values) == 1}


def _link(day, doc):
    # 巨潮文件路径区分大小写。多数文件使用大写 PDF，少数为小写。
    filename = doc if doc.endswith(".pdf") else f"{doc}.PDF"
    return f"https://static.cninfo.com.cn/finalpage/{day}/{filename}"


def get_dividends(codes: list[str], since: str, *, include_links: bool = True) -> dict[str, list[dict]]:
    """含起始日。返回税前每股现金、每股送转数，调用方按行情日截断未来除息。"""
    since = date.fromisoformat(since).isoformat()
    codes = list(dict.fromkeys(codes))
    if any(not re.fullmatch("[0-9]{6}", c) for c in codes):
        raise ValueError("需使用六位数字股票代码")
    result = {c: [] for c in codes}
    # 让每批数量相近，避免末批只含个别不分红公司导致源站返回空表。
    batches = (len(codes) + 49) // 50
    for i in range(batches):
        for row in _rows(codes[i::batches], since):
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
    if not include_links:
        return result
    # 索引仅保存历史公告 ID，不保存金额。增量查询失败时保留东方财富逐股来源。
    index = json.loads(Path(__file__).with_name("dividend_sources.json").read_text(encoding="utf-8"))
    ids = {(c, d): doc for c, rows in index.items() for d, doc in rows.items()}
    missing = {
        (c, e["noticeDate"])
        for c, rows in result.items()
        for e in rows
        if not (c == "920599" and e["noticeDate"] in _TONGLI_ARCHIVE)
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
                if doc in _PAY_DATES:
                    event["payDate"] = _PAY_DATES[doc]
            elif code == "920599" and notice in _TONGLI_ARCHIVE:
                doc = _TONGLI_ARCHIVE[notice]
                event["announcement"] = f"https://data.eastmoney.com/notices/detail/920599/{doc}.html"
        rows.sort(key=lambda e: (e["exDate"], e["cash"]), reverse=True)
    return result
