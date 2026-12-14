"""用已核对的上游样本复测首次补档，所有网络读取均在本地模拟。"""

import sys
import unittest
from decimal import Decimal
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import legacy_check
import legacy_dividends


def sina_row(notice, ex, record, *, cash="0", gift="0", transfer="0"):
    return [notice, gift, transfer, cash, "实施", ex, record, "--", "查看"]


class LegacyTests(unittest.TestCase):
    def test_compensation_is_not_a_dividend(self):
        rows = [
            sina_row("2019-10-29", "--", "2019-04-23", cash="2.87213"),
            sina_row("2018-10-18", "--", "2018-04-24", cash="2.07373"),
            sina_row("2017-08-31", "--", "2017-04-28", cash="0.4754"),
            sina_row("2016-03-16", "2016-03-23", "2016-03-22", transfer="5"),
        ]
        stock = dict(
            code="002192", listingDate="2007-12-05",
            events=[dict(exDate="2016-03-23", cash=0, bonus=0.5)],
        )
        with patch.object(legacy_check, "_rows", return_value=rows):
            self.assertEqual(legacy_check.compare(stock), (1, []))

    def test_unknown_or_changed_undated_record_still_blocks_publication(self):
        row = sina_row("2019-10-29", "--", "2019-04-23", cash="2.87213")
        for code, index, value in [
            ("000550", 0, "2019-10-29"),
            ("002192", 0, "2019-10-30"),
            ("002192", 2, "1"),
            ("002192", 3, "2.87"),
            ("002192", 6, "2019-04-24"),
        ]:
            changed = row.copy()
            changed[index] = value
            with (
                self.subTest(code=code, field=index),
                patch.object(legacy_check, "_rows", return_value=[changed]),
                self.assertRaisesRegex(ValueError, "缺少除权日"),
            ):
                legacy_check._sina(code, "2007-01-01")

    def test_reform_only_for_circulating_shares(self):
        for code, row in [
            ("600681", sina_row("2011-09-01", "2011-09-08", "2011-09-06", transfer="4")),
            ("600872", sina_row("2006-05-12", "2006-05-16", "2006-05-15", transfer="11")),
        ]:
            with self.subTest(code=code), patch.object(legacy_check, "_rows", return_value=[row]):
                self.assertEqual(legacy_check._sina(code, "1995-01-01"), {})

    def test_special_cash_added_once_and_linked_to_announcement(self):
        with patch.object(legacy_dividends, "_rows", return_value=[]):
            rows = legacy_dividends.get_legacy(["000550"])["000550"]
        self.assertEqual(len(rows), 1)
        self.assertEqual((rows[0]["exDate"], rows[0]["cash"]), ("2018-03-27", 2.317))
        self.assertTrue(rows[0]["announcement"].endswith("/2018-03-20/1204488117.PDF"))
        # 东财后续补齐同一笔派息时，仍然只记一次。
        upstream = dict(
            SECURITY_CODE="000550", EX_DIVIDEND_DATE="2018-03-27", EQUITY_RECORD_DATE="2018-03-26",
            NOTICE_DATE="2018-03-20", REPORT_DATE="2017-06-30", ASSIGN_PROGRESS="实施分配",
            PRETAX_BONUS_RMB="23.17", BONUS_IT_RATIO=None, BONUS_RATIO=None, IT_RATIO=None,
            IMPL_PLAN_PROFILE="10派23.17元",
        )
        with patch.object(legacy_dividends, "_rows", return_value=[upstream]):
            self.assertEqual(len(legacy_dividends.get_legacy(["000550"])["000550"]), 1)

    def test_bonus_uses_verified_share_capital_only_for_known_values(self):
        for code, day, original, expected, sina in [
            ("600210", "2001-09-25", "5.5069", 0.550687,
             sina_row("2001-09-18", "2001-09-25", "2001-09-24", transfer="5.50687")),
            ("600872", "1999-06-03", "4.2771", 134820270 / 315235680,
             sina_row("1999-05-28", "1999-06-03", "1999-06-02", gift="1.711", transfer="2.56609")),
        ]:
            raw = dict(
                SECURITY_CODE=code, EX_DIVIDEND_DATE=day, EQUITY_RECORD_DATE=sina[6],
                NOTICE_DATE=sina[0], REPORT_DATE=None, ASSIGN_PROGRESS="实施分配",
                PRETAX_BONUS_RMB=0, BONUS_IT_RATIO=original, BONUS_RATIO=sina[1],
                IT_RATIO=Decimal(original) - Decimal(sina[1]),
                IMPL_PLAN_PROFILE="",
            )
            with self.subTest(code=code), patch.object(legacy_check, "_rows", return_value=[sina]):
                event = legacy_dividends._event(raw)
                self.assertAlmostEqual(event["bonus"], expected, places=8)
                stock = dict(code=code, listingDate="1995-01-01", events=[event])
                self.assertEqual(legacy_check.compare(stock), (1, []))
                with self.assertRaisesRegex(ValueError, "历史送转数据变动"):
                    legacy_dividends._event(dict(raw, BONUS_IT_RATIO=5, BONUS_RATIO=0, IT_RATIO=5))
