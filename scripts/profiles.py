"""东方财富 F10 公司资料。标签取机构性质，与公司披露的实控人分列。"""

import json
import re
import time
from urllib.parse import urlencode
from urllib.request import Request, urlopen


_API = "https://datacenter-web.eastmoney.com/api/data/v1/get"
_COLUMNS = (
    "SECUCODE,SECURITY_CODE,SECURITY_NAME_ABBR,BOARD_NAME_1LEVEL,ORG_FORM,REAL_CONTROLER,CONTROL_HOLDER"
)
# 只对已知的机构性质做展示分组，不依据实控人名称、股票简称等猜测。
_FORMS = {
    "央企子公司": "央企",
    "中央金融企业": "央企",
    "地方国有企业": "地方国企",
    "其他国有企业": "其他国企",
    "大型民企": "民企",
    "中小微民企(中型)": "民企",
    "中小微民企(小型)": "民企",
    "中小微民企(微型)": "民企",
    "港澳台企业": "港澳台",
    "其他外资企业": "外资",
    "中外合资企业": "合资",
    "港澳台与大陆合资企业": "合资",
    "集体企业": "集体",
    "其他境外中企": "其他",
    "其他企业": "其他",
}


def _url(codes: list[str]) -> str:
    selected = ",".join(f'"{code}"' for code in codes)
    return (
        _API
        + "?"
        + urlencode(
            {
                "reportName": "RPT_F10_ORG_BASICINFO",
                "columns": _COLUMNS,
                "pageNumber": 1,
                "pageSize": len(codes),
                "source": "WEB",
                "client": "WEB",
                "filter": f'(SECURITY_TYPE="A股")(LISTING_STATE="0")(SECURITY_CODE in ({selected}))',
            }
        )
    )


def _fetch(codes: list[str]) -> list[dict]:
    request = Request(
        _url(codes),
        headers={
            "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0 Safari/537.36",
            "Referer": "https://emweb.eastmoney.com/",
        },
    )
    for attempt in range(3):
        try:
            with urlopen(request, timeout=20) as response:
                payload = json.load(response)
            if not payload.get("success"):
                raise ValueError(payload.get("message") or "东财 F10 返回失败")
            rows = payload["result"]["data"]
            found = {row["SECURITY_CODE"] for row in rows}
            if len(rows) != len(codes) or found != set(codes):
                raise ValueError(f"代码不匹配或重复，缺少 {sorted(set(codes) - found)}")
            for row in rows:
                if not row.get("BOARD_NAME_1LEVEL") or not row.get("ORG_FORM"):
                    raise ValueError(f"{row['SECURITY_CODE']} 缺少行业或机构性质")
            return rows
        except (OSError, ValueError, KeyError, TypeError) as exc:
            if attempt == 2:
                raise RuntimeError(f"东方财富公司资料核验失败，{exc}") from exc
            time.sleep(1 + attempt)


def get_profiles(codes: list[str]) -> dict[str, dict]:
    """按六位代码查询沪深北在市 A 股。缺行、缺字段或请求异常时阻止更新。"""
    if any(not re.fullmatch(r"[0-9]{6}", code) for code in codes):
        raise ValueError("公司资料查询需使用六位数字股票代码")
    codes = list(dict.fromkeys(codes))
    profiles = {}
    for offset in range(0, len(codes), 50):
        for row in _fetch(codes[offset : offset + 50]):
            code = row["SECURITY_CODE"]
            raw = row["ORG_FORM"]
            profiles[code] = {
                "industry": row["BOARD_NAME_1LEVEL"],
                "ownership": _FORMS.get(raw, "未分类"),
                "ownershipRaw": raw,
                "controller": row["REAL_CONTROLER"],
                "holder": row["CONTROL_HOLDER"],
                "source": _url([code]),
            }
    return profiles
