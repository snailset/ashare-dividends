"""东方财富 F10 在市 A 股的上市日期。取证券上市口径，可能早于现代码启用日。

北交所原精选层平移公司从精选层挂牌日连续计算，参见
https://www.bse.cn/important_news/200010914.html
https://www.bse.cn/service/code_mapping.html
"""

import json
import re
import time
from datetime import date, datetime, timedelta, timezone
from urllib.parse import urlencode
from urllib.request import Request, urlopen

_BASE = "https://datacenter-web.eastmoney.com/api/data/v1/get"
_CN = timezone(timedelta(hours=8))


def _batch(codes: list[str]) -> dict[str, str]:
    selected = ",".join(f'"{code}"' for code in codes)
    params = {
        "reportName": "RPT_F10_ORG_BASICINFO",
        "columns": "SECUCODE,SECURITY_CODE,SECURITY_NAME_ABBR,LISTING_DATE",
        "filter": f'(SECURITY_TYPE="A股")(LISTING_STATE="0")(SECURITY_CODE in ({selected}))',
        "pageSize": len(codes),
        "pageNumber": 1,
        "source": "WEB",
        "client": "WEB",
    }
    request = Request(
        _BASE + "?" + urlencode(params),
        headers={"User-Agent": "Mozilla/5.0", "Referer": "https://emweb.eastmoney.com/"},
    )
    today = datetime.now(_CN).date()
    for attempt in range(3):
        try:
            with urlopen(request, timeout=20) as response:
                data = json.load(response)
            if not data.get("success"):
                raise ValueError(data.get("message") or "未返回上市日期")
            result = data["result"]
            dates = {}
            for row in result["data"]:
                code = row["SECURITY_CODE"]
                day = date.fromisoformat(row["LISTING_DATE"][:10])
                if code in dates or code not in codes:
                    raise ValueError(f"上市日期记录重复或范围错误 {code}")
                if not date(1990, 12, 1) <= day <= today:
                    raise ValueError(f"上市日期超出范围 {code} {day}")
                dates[code] = day.isoformat()
            if len(dates) != len(codes) or result["count"] != len(codes):
                raise ValueError(f"上市日期不完整 {sorted(set(codes) - dates.keys())}")
            return dates
        except (OSError, ValueError, TypeError, KeyError) as exc:
            if attempt == 2:
                raise RuntimeError(f"东方财富上市日期核验失败，{exc}") from exc
            time.sleep(1 + attempt)


def get_listings(codes: list[str]) -> dict[str, str]:
    """按六位股票代码返回上市日期，格式 YYYY-MM-DD。缺少任何记录时抛出异常。"""
    if any(not re.fullmatch(r"[0-9]{6}", code) for code in codes):
        raise ValueError("上市日期查询需使用六位数字代码")
    unique = list(dict.fromkeys(codes))
    dates = {}
    for offset in range(0, len(unique), 50):
        dates.update(_batch(unique[offset : offset + 50]))
    return dates
