"""将构建产物发布到独立版本目录，所有文件就绪后再切换 current。"""

import argparse
import json
import shutil
from datetime import date, datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
ASSETS = ("index.html", "app.js", "app.css", "logo.svg", "snapshot.js")


def snapshot_day(path):
    raw = path.read_text(encoding="utf-8").strip()
    if not raw.startswith("window.DIVIDENDS=") or not raw.endswith(";"):
        raise ValueError(f"{path} 快照格式不正确")
    data = json.loads(raw.split("=", 1)[1][:-1])
    if not data["stocks"] or data["dates"][-1] != data["asOf"]:
        raise ValueError(f"{path} 股票池为空或收盘日不一致")
    return date.fromisoformat(data["asOf"])


def deploy(dist, home):
    current = home / "current"
    if current.exists() and not current.is_symlink():
        raise ValueError(f"{current} 已存在且不是软链接，请检查发布目录")
    for name in ASSETS:
        path = dist / name
        if not path.is_file() or not path.stat().st_size:
            raise ValueError(f"缺少构建产物或文件为空 {path}")
    day = snapshot_day(dist / "snapshot.js")
    if current.is_symlink() and snapshot_day(current / "snapshot.js") > day:
        raise ValueError("线上快照收盘日较新，取消发布")

    version = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%S%fZ")
    release = home / "releases" / version
    release.mkdir(parents=True)
    pointer = home / f".current-{version}"
    try:
        for name in ASSETS:
            target = release / name
            shutil.copyfile(dist / name, target)
            target.chmod(0o644)
        release.chmod(0o755)
        pointer.symlink_to(release.relative_to(home))
        pointer.replace(current)
    except Exception:
        pointer.unlink(missing_ok=True)
        shutil.rmtree(release)
        raise
    print(f"已部署 {current} → {release.name}，收盘日 {day}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("home", type=Path, help="站点根目录，包含 releases 和 current")
    deploy(ROOT / "dist", parser.parse_args().home)
