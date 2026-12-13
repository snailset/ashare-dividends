"""逐笔核对本地快照近 12 个月的现金分红与巨潮实施公告。独立运行，无需更新网页。

在仓库根目录、已激活的 Python 环境中执行
  python -m pip install "pypdf==6.21.4"   # 更新时核验新增记录所需
  python scripts/audit_pdf.py            # 可复用 audit/日期.json 中完全相同的记录
  python scripts/audit_pdf.py --force    # 全部重新下载核验

核验证券代码、登记日、除息日、税前派息及同公告合计。按公告全文匹配，金额统一
为每股人民币。遇到未识别的版式、扫描件或金额冲突，报错并保留原记录，需人工复核。
"""

import argparse
from concurrent.futures import ThreadPoolExecutor
from datetime import date
from decimal import Decimal
from hashlib import sha256
from io import BytesIO
import json
from pathlib import Path
import re
import time
import unicodedata
from urllib.request import Request, urlopen

ROOT = Path(__file__).resolve().parents[1]
AUDIT = ROOT / "audit"
FIELDS = ("code", "exDate", "period", "noticeDate", "recordDate", "cash", "announcement")
CHECKS = ("securityMatch", "exDateMatch", "recordDateMatch", "grossCashMatch")
CASH = re.compile(
    r"每(10)?股(?:A股|普通股)?(?:派发|派送|派|分配|发放)?(?:\d{4}年末期)?"
    r"(?:人民币)?(?:现金(?:红利|股息|股利|分红)?|股息|红利)?(?:为|:)?(?:人民币)?(\d+(?:\.\d+)?)元"
)


def per_share(match):
    return Decimal(match[2]) / (10 if match[1] else 1)


def day_pattern(day):
    d = date.fromisoformat(day)
    # PDF 表格提取后相邻的日期可能直接拼接，例如 2026/7/212026/7/21。
    return re.compile(
        rf"{d.year}[/年.\-]0?{d.month}[/月.\-]0?{d.day}(?![0-9])"
        rf"|{d.year}/0?{d.month}/0?{d.day}(?=20[2-9][0-9]/)"
    )


def download(url):
    from pypdf import PdfReader

    request = Request(
        url, headers={"User-Agent": "Mozilla/5.0", "Referer": "https://www.cninfo.com.cn/"}
    )
    for attempt in range(3):
        time.sleep(0.25 + attempt)
        try:
            with urlopen(request, timeout=20) as response:
                raw = response.read()
            if not raw.startswith(b"%PDF-"):
                raise ValueError("未返回 PDF 文件")
            break
        except (OSError, ValueError):
            if attempt == 2:
                raise
    pages = [
        re.sub(r"\s+", "", unicodedata.normalize("NFKC", p.extract_text()))
        for p in PdfReader(BytesIO(raw)).pages
    ]
    return sha256(raw).hexdigest(), pages


def verify(url, rows):
    digest, pages = download(url)
    text = "".join(pages)
    amounts = [
        (per_share(m), i, m[0]) for i, page in enumerate(pages, 1) for m in CASH.finditer(page)
    ]
    # 合并公告可以列出两笔派息，如兔宝宝 2026-06-01。首项应等于分项合计。
    total = sum(Decimal(str(r["cash"])) for r in rows)
    # 有些公司在首页先列出全年合计、除息参考价或原预案。仅在正文明确本次方案，
    # 且相应的分项合计或调整依据也得到确认时，接受与首页首项不同的金额。
    if not amounts or amounts[0][0] != total:
        section = re.search(r"二、(?:本次实施的)?(?:权益分派|利润分配|利润分派)方案", text)
        before, after = (text[: section.start()], text[section.end() :]) if section else ("", "")
        actual = CASH.search(after)
        annual = (
            "全年" in before
            and "中期已" in before
            and ("末期" in before or "年末以" in before)
            and len(amounts) >= 3
            and amounts[0][0] == amounts[1][0] + amounts[2][0]
            and amounts[2][0] == total
        )
        adjusted = (
            "除权除息价格计算时" in before or "分配比例由" in before and "变动至" in before
        ) and any(per_share(m) == total for m in CASH.finditer(before))
        if not actual or per_share(actual) != total or not (annual or adjusted):
            raise ValueError(f"公告金额与快照合计 {total} 不符或无法提取")
    for row in rows:
        # 同一日期可能先出现在办税提示等段落。定位同时列出登记日、除权日的正文页。
        ex = day_pattern(row["exDate"])
        record = day_pattern(row["recordDate"])
        page = None
        for match in ex.finditer(text):
            context = text[max(0, match.start() - 90) : match.end()]
            if "除" in context and record.search(context):
                page = next(
                    i for i in range(1, len(pages) + 1) if len("".join(pages[:i])) >= match.end()
                )
                break
        if row["code"] not in pages[0] or page is None:
            raise ValueError("未在首页确认代码，或未在除息日期附近确认登记日")
        evidence = next((a for a in amounts if a[0] == Decimal(str(row["cash"]))), None)
        if not page or not evidence:
            raise ValueError(f"{row['period']} 分项金额或日期无法确认")
        row.update(
            sha256=digest,
            **dict.fromkeys(CHECKS, True),
            page=evidence[1],
            evidence=evidence[2],
            exDatePage=page,
            noticeCashPerShare=float(total),
        )


def cache_key(row):
    return tuple(row[f] for f in FIELDS)


def load_cache():
    cache = {}
    for path in sorted(AUDIT.glob("????-??-??.json")):
        for row in json.loads(path.read_text(encoding="utf-8")):
            evidence = CASH.fullmatch(row.get("evidence", ""))
            if (
                all(row.get(k) is True for k in CHECKS)
                and evidence
                and row.get("page")
                and row.get("exDatePage")
                and re.fullmatch("[a-f0-9]{64}", row.get("sha256", ""))
                and per_share(evidence) == Decimal(str(row["cash"]))
            ):
                cache[cache_key(row)] = row
    return cache


def audit(data, force=False):
    rows, groups = [], {}
    for stock in sorted(data["stocks"], key=lambda s: s["code"]):
        for event in stock["events"]:
            if not data["start"] < event["exDate"] <= data["asOf"] or not event["cash"]:
                continue
            url = event.get("announcement") or ""
            if not re.fullmatch(
                r"https://static\.cninfo\.com\.cn/finalpage/[0-9-]{10}/\d+\.(?:PDF|pdf)", url
            ):
                raise ValueError(f"{stock['code']} {event['exDate']} 缺少可核验的巨潮公告")
            row = {"code": stock["code"], **{k: event[k] for k in FIELDS[1:]}}
            rows.append(row)
            groups.setdefault(url, []).append(row)
    if not rows or len(rows) != len({cache_key(r) for r in rows}):
        raise ValueError("快照中现金分红缺失或重复")
    cache = {} if force else load_cache()
    errors, tasks = [], {}
    with ThreadPoolExecutor(max_workers=4) as pool:
        for url, group in groups.items():
            # 逐笔比对全部字段，同一公告的各笔还须来自同一文件且公告合计未变化。
            cached = [cache.get(cache_key(r), {}) for r in group]
            total = sum(Decimal(str(r["cash"])) for r in group)
            if (
                all(r and Decimal(str(r["noticeCashPerShare"])) == total for r in cached)
                and len({r["sha256"] for r in cached}) == 1
            ):
                for row, evidence in zip(group, cached):
                    row.update(evidence)
            else:
                tasks[pool.submit(verify, url, group)] = group[0]
        for task, record in tasks.items():
            try:
                task.result()
            except Exception as exc:
                errors.append(f"{record['code']} {record['exDate']} {record['announcement']} {exc}")
    if errors:
        raise ValueError("以下公告需人工复核\n" + "\n".join(errors))
    print(f"已核验 {len(rows)} 笔、{len(groups)} 份公告，其中新下载 {len(tasks)} 份。")
    return rows


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="用巨潮实施公告核对本期近 12 个月税前派息")
    parser.add_argument("--force", action="store_true", help="忽略已核验记录并全部重新下载")
    args = parser.parse_args()
    snapshot = (ROOT / "public" / "snapshot.js").read_text(encoding="utf-8")
    data = json.loads(snapshot.removeprefix("window.DIVIDENDS=").strip().removesuffix(";"))
    day = date.fromisoformat(data["asOf"]).isoformat()
    verified = audit(data, args.force)
    AUDIT.mkdir(exist_ok=True)
    out = AUDIT / (day + ".json")
    out.write_text(json.dumps(verified, ensure_ascii=False, indent=2), encoding="utf-8")
    print(out)
