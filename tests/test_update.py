"""离线核验滚动派息、双源对账、快照发布及当前网页数据。"""

import json
import os
import sys
import importlib
import unittest
from datetime import date
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
update = importlib.import_module("update")


def event(day, cash, bonus=0):
    return {"exDate": day, "cash": cash, "bonus": bonus}


class CashTests(unittest.TestCase):
    def test_previous_calendar_year(self):
        for day, expected in [
            ("2024-02-29", "2023-02-28"),
            ("2025-02-28", "2024-02-28"),
            ("2024-03-01", "2023-03-01"),
            ("2025-01-01", "2024-01-01"),
        ]:
            with self.subTest(day=day):
                self.assertEqual(
                    update.previous_year(date.fromisoformat(day)), date.fromisoformat(expected)
                )

    def test_open_start_closed_end_and_future_excluded(self):
        rows = [
            event("2023-02-28", 2),
            event("2023-03-01", 0.1),
            event("2024-02-29", 0.2),
            event("2024-03-01", 3, 1),
        ]
        self.assertEqual(update.cash_total(rows, "2023-02-28", "2024-02-29"), 0.3)
        self.assertEqual(update.cash_total([], "2023-02-28", "2024-02-29"), 0)

    def test_same_day_periods_and_repeated_share_changes(self):
        # 两个报告期同日派发，送转增量按原股数相加。随后一次纯转增，最后一次只派息。
        rows = [
            event("2023-02-01", 0.3),
            event("2023-04-01", 0.2, 0.2),
            event("2023-04-01", 0.4, 0.3),
            event("2023-07-01", 0, 1),
            event("2023-10-01", 0.1),
        ]
        expected = (0.3 + 0.2 + 0.4) / 1.5 / 2 + 0.1
        for order in [rows, rows[::-1]]:
            self.assertAlmostEqual(update.cash_total(order, "2022-12-31", "2023-12-31"), expected)


class ValidationTests(unittest.TestCase):
    def test_order_rounding_and_announced_future(self):
        rows = [event("2023-06-01", 0.1234564), event("2023-06-01", 0.09)]
        check = [rows[1], event("2023-06-01", 0.123456), event("2024-01-02", 9)]
        update.validate("000001", rows, check, "2023-12-31")

    def test_empty_duplicate_missing_or_inconsistent(self):
        a, b = event("2023-06-01", 0.1), event("2023-06-01", 0.2)
        for rows, check in [
            ([], []),
            ([a], []),
            ([a], [a, a]),
            ([a, b], [event("2023-06-01", 0.3)]),
            ([a], [event("2023-06-02", 0.1)]),
            ([a], [event("2023-06-01", 0.100001)]),
            ([a], [event("2023-06-01", 0.1, 0.1)]),
        ]:
            with self.subTest(rows=rows, check=check), self.assertRaisesRegex(ValueError, "000001"):
                update.validate("000001", rows, check, "2023-12-31")


class PublishTests(unittest.TestCase):
    def setUp(self):
        # 所有写入只落在本次测试的独立目录。
        root = Path(self.enterContext(TemporaryDirectory()))
        self.enterContext(patch.object(update, "ROOT", root))
        self.audit = root / "audit"
        self.enterContext(patch.object(update, "AUDIT", self.audit))
        self.dest = root / "site"
        self.dest.mkdir()
        (self.dest / "index.html").touch()
        self.public = root / "public" / "snapshot.js"
        self.public.parent.mkdir()
        self.deployed = self.dest / "snapshot.js"
        self.old = b'window.DIVIDENDS={"asOf":"2023-01-01"};\n'
        self.public.write_bytes(self.old)
        self.deployed.write_bytes(self.old)
        self.new = {"asOf": "2023-02-01", "name": "测试数据"}

    def test_newer_deployed_snapshot_aborts_before_either_write(self):
        newer = b'window.DIVIDENDS={"asOf":"2023-03-01"};\n'
        self.deployed.write_bytes(newer)
        with patch.object(update, "save_archives") as save, self.assertRaises(ValueError):
            update.publish(self.new, self.dest, verified=[{"code": "000001"}])
        save.assert_not_called()
        self.assertFalse(self.audit.exists())
        self.assertEqual(self.public.read_bytes(), self.old)
        self.assertEqual(self.deployed.read_bytes(), newer)

    def test_invalid_payload_preserves_both_copies(self):
        with self.assertRaises(ValueError):
            update.publish(dict(self.new, price=float("nan")), self.dest)
        self.assertEqual(self.public.read_bytes(), self.old)
        self.assertEqual(self.deployed.read_bytes(), self.old)

    def test_failed_replace_keeps_previous_file_and_cleans_up(self):
        with (
            patch.object(update.os, "replace", side_effect=PermissionError),
            self.assertRaises(PermissionError),
        ):
            update.publish(self.new, self.dest)
        self.assertEqual(self.public.read_bytes(), self.old)
        self.assertEqual(self.deployed.read_bytes(), self.old)
        self.assertEqual(set(self.public.parent.iterdir()), {self.public})
        self.assertEqual(set(self.dest.iterdir()), {self.deployed, self.dest / "index.html"})

    def test_second_failure_rolls_back_source(self):
        original = update.os.replace

        def fail_deployment(src, target):
            if target == self.deployed:
                raise PermissionError
            original(src, target)

        with (
            patch.object(update.os, "replace", side_effect=fail_deployment),
            self.assertRaises(PermissionError),
        ):
            update.publish(self.new, self.dest)
        self.assertEqual(self.public.read_bytes(), self.old)
        self.assertEqual(self.deployed.read_bytes(), self.old)

    def test_failed_deployment_restores_archives_and_removes_new_audit(self):
        coverage = self.public.parent.parent / "data" / "coverage.csv"
        coverage.parent.mkdir()
        coverage.write_bytes(b"old")
        original = update.os.replace

        def fail_deployment(src, target):
            if target == self.deployed:
                self.assertEqual(coverage.read_bytes(), b"new")
                raise PermissionError
            original(src, target)

        with (
            patch.object(update.os, "replace", side_effect=fail_deployment),
            patch.object(update, "save_archives", side_effect=lambda data, write: write(coverage, b"new")),
            self.assertRaises(PermissionError),
        ):
            update.publish(self.new, self.dest, verified=[{"code": "000001"}])
        self.assertEqual(coverage.read_bytes(), b"old")
        self.assertEqual(list(self.audit.iterdir()), [])
        self.assertEqual(self.public.read_bytes(), self.old)
        self.assertEqual(self.deployed.read_bytes(), self.old)

    @unittest.skipUnless(os.name == "posix", "POSIX 文件权限")
    def test_snapshot_readable_by_separate_web_server_user(self):
        self.deployed.chmod(0o600)
        self.public.unlink()
        update.publish(self.new, self.dest)
        for path in (self.public, self.deployed):
            self.assertEqual(path.stat().st_mode & 0o777, 0o644)

    def test_success_writes_identical_utf8_copies(self):
        update.publish(self.new, self.dest)
        self.assertEqual(self.public.read_bytes(), self.deployed.read_bytes())
        self.assertEqual(read_snapshot(self.deployed), self.new)


def read_snapshot(path):
    text = path.read_text(encoding="utf-8").strip()
    prefix = "window.DIVIDENDS="
    if not text.startswith(prefix) or not text.endswith(";"):
        raise ValueError("网页快照格式错误")
    return json.loads(text[len(prefix) : -1])


class PublishedDataTests(unittest.TestCase):
    def test_pool_covers_sources_and_representatives(self):
        data = read_snapshot(ROOT / "public" / "snapshot.js")
        members = {stock["code"]: stock for stock in data["stocks"]}
        self.assertEqual(len(data["sources"]), 8)
        for source in data["sources"]:
            if source["id"] != "000300":
                self.assertEqual(
                    sum(source["id"] in s["indexes"] for s in members.values()), source["size"]
                )
        self.assertEqual(
            set(data["representatives"]), {k for k, s in members.items() if s["representative"]}
        )
        self.assertTrue({"600941", "600900", "000333"} <= members.keys())
        for s in members.values():
            self.assertTrue(
                s["representative"]
                or s["tracked"]
                or any(idx != "000300" for idx in s["indexes"])
                or ("000300" in s["indexes"] and s["yieldRate"] >= data["threshold"])
            )
        self.assertEqual(data["verifiedEvents"], sum(s["times"] for s in members.values()))
        self.assertEqual(
            data["verifiedPDFs"],
            len(
                {
                    e["announcement"]
                    for s in members.values()
                    for e in s["events"]
                    if data["start"] < e["exDate"] <= data["asOf"] and e["cash"] > 0
                }
            ),
        )

    def test_snapshot_invariants(self):
        data = read_snapshot(ROOT / "public" / "snapshot.js")
        stocks, days = data["stocks"], data["dates"]
        self.assertGreaterEqual(len(stocks), 100)
        self.assertEqual(len({s["code"] for s in stocks}), len(stocks))
        self.assertEqual(days, sorted(set(days)))
        self.assertGreaterEqual(len(days), 210)
        self.assertEqual(days[-1], data["asOf"])
        self.assertEqual(
            data["start"], update.previous_year(date.fromisoformat(data["asOf"])).isoformat()
        )
        for s in stocks:
            with self.subTest(stock=s["code"]):
                self.assertRegex(s["code"], r"^[0-9]{6}$")
                for field in ["name", "industry", "ownership", "source", "events"]:
                    self.assertTrue(s[field], field)
                self.assertEqual(s["date"], data["asOf"])
                self.assertGreater(s["price"], 0)
                self.assertEqual(s["prices"][-1], s["price"])
                self.assertEqual(len(s["prices"]), len(days))
                self.assertEqual(len(s["yieldHistory"]), len(days))
                self.assertEqual(len(s["annual"]), 5)
                self.assertEqual(
                    s["streak"], next((i for i, v in enumerate(reversed(s["annual"])) if v == 0), 5)
                )
                selected = [e for e in s["events"] if data["start"] < e["exDate"] <= data["asOf"]]
                self.assertEqual(s["times"], sum(e["cash"] > 0 for e in selected))
                for e in s["events"]:
                    if e["recordDate"]:
                        self.assertLess(e["recordDate"], e["exDate"])
                    self.assertGreaterEqual(e["cash"], 0)
                    self.assertGreaterEqual(e["bonus"], 0)
                    self.assertTrue(e["source"].startswith("https://"))
                # 按持有一股、逐次收息增股正向推演，独立检查脚本的倒序折算。
                cash, shares = 0, 1
                for day in sorted({e["exDate"] for e in selected}):
                    group = [e for e in selected if e["exDate"] == day]
                    cash += shares * sum(e["cash"] for e in group)
                    shares *= 1 + sum(e["bonus"] for e in group)
                self.assertAlmostEqual(s["ttm"], cash / shares, places=8)
                rate = 100 * cash / shares / s["price"]
                self.assertAlmostEqual(s["yieldRate"], rate, places=8)
                self.assertAlmostEqual(s["yieldHistory"][-1], rate, delta=0.00000051)


if __name__ == "__main__":
    unittest.main()
