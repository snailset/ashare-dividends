"""用独立版本目录验证静态网页发布，不访问实际站点。"""

import json
import os
import sys
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import deploy


@unittest.skipUnless(os.name == "posix", "Linux 软链接发布")
class DeploymentTests(unittest.TestCase):
    def setUp(self):
        root = Path(self.enterContext(TemporaryDirectory()))
        self.dist = root / "dist"
        self.dist.mkdir()
        self.home = root / "site"
        self.current = self.home / "current"
        for name in (*deploy.ASSETS, "private.log"):
            (self.dist / name).write_text(name)
        self.snapshot("2026-12-11")

    def snapshot(self, day):
        body = json.dumps({"asOf": day, "dates": [day], "stocks": [{"code": "000001"}]})
        (self.dist / "snapshot.js").write_text(f"window.DIVIDENDS={body};\n")

    def test_switch_keeps_previous_release_and_only_serves_assets(self):
        deploy.deploy(self.dist, self.home)
        old = self.current.resolve()
        (self.dist / "index.html").write_text("v2")
        deploy.deploy(self.dist, self.home)
        self.assertTrue(self.current.is_symlink())
        self.assertNotEqual(self.current.resolve(), old)
        self.assertEqual((old / "index.html").read_text(), "index.html")
        self.assertEqual((self.current / "index.html").read_text(), "v2")
        self.assertEqual({f.name for f in self.current.iterdir()}, set(deploy.ASSETS))

    def test_invalid_or_older_build_keeps_online_release(self):
        deploy.deploy(self.dist, self.home)
        old = self.current.resolve()
        self.snapshot("2026-12-10")
        with self.assertRaisesRegex(ValueError, "收盘日较新"):
            deploy.deploy(self.dist, self.home)
        (self.dist / "snapshot.js").write_text("truncated")
        with self.assertRaisesRegex(ValueError, "快照格式"):
            deploy.deploy(self.dist, self.home)
        (self.dist / "app.js").unlink()
        with self.assertRaisesRegex(ValueError, "构建产物"):
            deploy.deploy(self.dist, self.home)
        self.assertEqual(self.current.resolve(), old)

    def test_copy_failure_never_switches_current(self):
        deploy.deploy(self.dist, self.home)
        old = self.current.resolve()
        with patch("deploy.shutil.copyfile", side_effect=PermissionError), self.assertRaises(PermissionError):
            deploy.deploy(self.dist, self.home)
        self.assertEqual(self.current.resolve(), old)
        self.assertEqual(list((self.home / "releases").iterdir()), [old])
