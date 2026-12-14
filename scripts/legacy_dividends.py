"""历史事件补档。保留当时口径的每股税前现金及送转数，由使用方处理跨期送转。

数据来自东方财富分红送配表。legacy_sources.json 以代码和公告日索引巨潮原件，
早期无原件的记录可点开逐股来源复核。空列表表示来源未提供符合条件的事件。
"""

from datetime import date
from decimal import Decimal
import json
from pathlib import Path
import re

from dividends import _rows

_CNINFO = "https://static.cninfo.com.cn/finalpage/"
# 常规表缺少的特别分配。日期依次为公告、登记、除息和发放，金额已转换为元/股。
_EXTRA = (
    ("000550", "2017年中期特别", "2018-03-20", "2018-03-26", "2018-03-27", "2018-03-27", 2.317, 0),
    ("600036", "2006年特别", "2006-09-15", "2006-09-20", "2006-09-21", "2006-09-27", 0.18, 0),
    (
        "000776",
        "2007、2008年剩余红利",
        "2010-04-28",
        "2010-05-06",
        "2010-05-07",
        "2010-05-07",
        2,
        0,
    ),
    (
        "000425",
        "发行H股前滚存利润",
        "2011-03-10",
        "2011-03-15",
        "2011-03-16",
        "2011-03-16",
        0.12,
        1,
    ),
    ("601336", "2012年特别", "2012-08-10", "2012-08-15", "2012-08-16", "2012-08-24", 0.32056, 0),
    ("600332", "2014年特别", "2014-01-17", "2014-01-22", "2014-01-23", "2014-02-28", 0.06, 0),
    ("600332", "2016年特别", "2016-11-22", "2016-11-25", "2016-11-28", "2016-11-28", 0.3, 0),
)

# 股改同期实施的全体股东分配。只计公告列明的税前派现和送转，剔除定向对价。
# 末列是巨潮实施公告 ID。
_COMMON_REFORM = (
    ("600900", "2005-08-09", "2005-08-11", "2005-08-12", "2005-08-17", 0.174, 0.0421, "15741098"),
    ("600016", "2005-10-21", "2005-10-24", "2005-10-25", None, 0, 0.155, "16060540"),
    ("600971", "2006-02-09", "2006-02-13", "2006-02-14", "2006-02-16", 1, 0, "16427464"),
    ("600036", "2006-02-22", "2006-02-23", "2006-02-24", None, 0, 0.08589, "16476009"),
    ("600323", "2006-05-18", "2006-05-19", "2006-05-22", "2006-05-25", 0.15, 0, "17113175"),
    ("600519", "2006-05-22", "2006-05-23", "2006-05-24", "2006-05-29", 0.591, 0, "17136922"),
    ("600282", "2006-10-20", "2006-10-23", "2006-10-24", "2006-10-27", 0.28, 0, "18479277"),
    ("000895", "2007-06-26", "2007-06-27", "2007-06-28", None, 0, 0.18, "29342028"),
    (
        "000975",
        "2008-01-18",
        "2008-01-23",
        "2008-01-24",
        "2008-01-24",
        0.01515,
        0.48485,
        "36747972",
    ),
)

# 上海医药 2010 年变更证券代码。东方财富新代码表未收录原 600849 的这些记录。
# 采用新浪旧代码分红配股明细和巨潮公告，1998 年档案的公告日明显晚于除息日，留空。
# 2001 年的精确转增数出自上海医药募集说明书第 35 页。
_SH_PHARMA = (
    ("1995-05-04", "1995-05-09", "1995-05-10", 0.218, 0),
    ("1996-05-06", "1996-05-09", "1996-05-10", 0.19, 0),
    ("1997-06-03", "1997-06-06", "1997-06-09", 0.12, 0.5),
    ("", "1998-05-29", "1998-06-01", 0.15, 0),
    ("1999-04-29", "1999-05-05", "1999-05-06", 0, 0.5),
    ("2000-08-16", "2000-08-18", "2000-08-21", 0.1, 0),
    ("2001-05-09", "2001-05-14", "2001-05-15", 0.1, 0.169852),
    ("2002-07-22", "2002-07-25", "2002-07-26", 0.09, 0),
    ("2003-06-14", "2003-06-18", "2003-06-19", 0.2, 0.5),
    ("2004-08-16", "2004-08-19", "2004-08-20", 0.09, 0),
    ("2005-08-15", "2005-08-18", "2005-08-19", 0.08, 0),
    ("2006-08-15", "2006-08-18", "2006-08-21", 0.025, 0),
    ("2007-08-10", "2007-08-15", "2007-08-16", 0, 0.2),
    ("2008-08-19", "2008-08-22", "2008-08-25", 0.05, 0),
    ("2009-06-05", "2009-06-10", "2009-06-11", 0.045, 0),
)

# 920599 早年在新三板采用 834599。公告存档的日期和金额按原文核对。
_TONGLI = {
    "2017-10-20": "AN201710200965800142",
    "2018-09-06": "AN201809061189911035",
    "2019-05-15": "AN201905151330003365",
    "2020-05-19": "AN202005191379953118",
    "2020-09-09": "AN202009091409692746",
}

# 已核对实施公告的差异化分配和普通、特别股息合并派发。按普通流通 A 股的税前现金计。
_RETAIL = {
    ("601318", "2018-06-07"): (1.0, 1.2),  # 30 周年特别分红每股 0.20 元
    ("601600", "2007-10-24"): (0.137, 0.15),  # 中期加特别股息，每股合计 0.15 元
    ("600900", "2016-07-19"): (0.12946, 0.4),
    ("600900", "2017-07-14"): (0.725, 0.725),
    ("600989", "2019-09-27"): (0.32091, 0.32091),
    ("600989", "2020-06-04"): (0.32091, 0.32091),
}

# 以配股后的实际股本折算送转。值为东财每股原值、核实值、巨潮股本变动说明。
_BONUS_CORRECTIONS = {
    # 紫江企业每 10 股转增 5.50687 股，见募集说明书摘要第 19 页。
    ("600210", "2001-09-25"): (0.55069, 0.550687, "2009-12-24/57431668.PDF"),
    # 中炬高新按新增股数 134,820,270 除以配股后的 315,235,680 股，见第 6 页。
    ("600872", "1999-06-03"): (0.42771, 0.42768087, "2015-03-05/1200670975.PDF"),
}


def _iso(value):
    return date.fromisoformat(value[:10]).isoformat() if value else ""


def _event(raw):
    c = raw["SECURITY_CODE"]
    ex, record, notice, period = (
        _iso(raw[k]) for k in ("EX_DIVIDEND_DATE", "EQUITY_RECORD_DATE", "NOTICE_DATE", "REPORT_DATE")
    )
    if not ex or raw["ASSIGN_PROGRESS"] != "实施分配":
        return None
    # 鄂尔多斯该笔仅向 B 股派发，见巨潮 2001-07-01/507659.html。
    if (c, ex) == ("600295", "2001-07-11"):
        return None
    cash, total, gift, transfer = (
        Decimal(str(raw[k] or 0))
        for k in ("PRETAX_BONUS_RMB", "BONUS_IT_RATIO", "BONUS_RATIO", "IT_RATIO")
    )
    if not cash and not total and not gift and not transfer:
        return None
    if min(cash, total, gift, transfer) < 0 or total != gift + transfer or record >= ex:
        raise ValueError(f"{c} {ex} 历史分红日期或送转数异常")
    value, bonus = float(cash / 10), float(total / 10)
    source = f"https://data.eastmoney.com/yjfp/detail/{c}.html"
    if adjustment := _RETAIL.get((c, ex)):
        if value not in adjustment:
            raise ValueError(f"{c} {ex} 分红数据变动，请核对原公告")
        value = adjustment[1]
    else:
        plan = re.search(r"派([\d.]+)元", raw["IMPL_PLAN_PROFILE"] or "")
        if (Decimal(plan[1]) if plan else 0) != cash:
            raise ValueError(f"{c} {ex} 历史派现字段与方案不符，请核验公告")
    if correction := _BONUS_CORRECTIONS.get((c, ex)):
        reported, actual, path = correction
        if bonus not in (reported, actual):
            raise ValueError(f"{c} {ex} 历史送转数据变动，请核对原公告")
        bonus, source = actual, _CNINFO + path
    if (c, ex) == ("000001", "1992-03-23"):
        record, notice = "1992-03-20", "1992-03-14"
        source = "https://basic.10jqka.com.cn/144/000001/bonus.html"
    if (c, ex) == ("601318", "2015-09-09"):
        notice = "2015-08-29"
    if (c, ex) == ("601939", "2008-11-17"):
        notice = "2008-11-11"
    if (c, ex) == ("600546", "2006-09-21"):
        bonus = 0.818182
    if (c, ex) == ("000830", "2000-10-16"):
        bonus = 0.153846
        source = _CNINFO + "2015-04-14/1200826780.PDF"
    return dict(
        exDate=ex,
        cash=value,
        bonus=bonus,
        payDate=None,
        period=period,
        noticeDate=notice,
        recordDate=record,
        source=source,
    )


def _add(events, code, event, until):
    if code not in events or event["exDate"] > until:
        return
    existing = [r for r in events[code] if r["exDate"] == event["exDate"]]
    if existing:
        if len(existing) != 1 or any(existing[0][k] != event[k] for k in ("cash", "bonus")):
            raise ValueError(f"{code} {event['exDate']} 已补录的历史分配与来源冲突")
        return
    events[code].append(event)


def get_legacy(codes: list[str], until: str = "2020-12-31") -> dict[str, list[dict]]:
    """按除权日截至指定日（含）读取历史记录，不将无记录的股票排除出结果。"""
    until = date.fromisoformat(until).isoformat()
    codes = list(dict.fromkeys(codes))
    if any(not re.fullmatch("[0-9]{6}", c) for c in codes):
        raise ValueError("需使用六位股票代码")
    result = {c: [] for c in codes}
    index = json.loads(Path(__file__).with_name("legacy_sources.json").read_text(encoding="utf8"))
    for start in range(0, len(codes), 50):
        for row in _rows(codes[start : start + 50], "1980-01-01"):
            if _iso(row["EX_DIVIDEND_DATE"]) <= until and (event := _event(row)):
                result[row["SECURITY_CODE"]].append(event)
    extra = list(_EXTRA)
    for code, notice, record, ex, pay, cash, bonus, doc in _COMMON_REFORM:
        index.setdefault(code, {})[notice] = f"{notice}/{doc}.PDF"
        extra.append((code, "股改同期分配", notice, record, ex, pay, cash, bonus))
    for code, period, notice, record, ex, pay, cash, bonus in extra:
        _add(
            result,
            code,
            dict(
                period=period,
                noticeDate=notice,
                recordDate=record,
                exDate=ex,
                payDate=pay,
                cash=cash,
                bonus=bonus,
                source=_CNINFO + index[code][notice],
            ),
            until,
        )
    for notice, record, ex, cash, bonus in _SH_PHARMA:
        source = (
            "https://vip.stock.finance.sina.com.cn/corp/go.php/vISSUE_ShareBonus/stockid/600849.phtml"
        )
        if ex == "2001-05-15":
            source = "https://static.sse.com.cn/bond/bridge2/disclosure/announcement/c/202505/46567a_20250521_SJM7.pdf"
        _add(
            result,
            "601607",
            dict(
                period="原600849",
                noticeDate=notice,
                recordDate=record,
                exDate=ex,
                payDate=None,
                cash=cash,
                bonus=bonus,
                source=source,
            ),
            until,
        )
    for code, rows in result.items():
        for event in rows:
            notice = event["noticeDate"]
            if path := index.get(code, {}).get(notice):
                event["announcement"] = _CNINFO + path
            elif code == "920599" and notice in _TONGLI:
                event["announcement"] = (
                    f"https://data.eastmoney.com/notices/detail/920599/{_TONGLI[notice]}.html"
                )
        rows.sort(key=lambda e: (e["exDate"], e["cash"]), reverse=True)
    return result
