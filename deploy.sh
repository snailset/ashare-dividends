#!/usr/bin/env bash
# Linux 上的构建、校验、发布和数据更新共用一个入口。
set -euo pipefail
cd -- "$(dirname -- "${BASH_SOURCE[0]}")"
export PATH="$PWD/.tools/node/bin:$PATH" PYTHONUTF8=1
home=${ASHARE_HOME:-/data00/ashare-dividends}
python=.venv/bin/python
usage() {
    cat <<'HELP'
./deploy.sh setup                    安装 Python 和 npm 锁定依赖
./deploy.sh build                    类型检查并构建 dist/
./deploy.sh test                     离线复算快照、运行 Python 测试
./deploy.sh browser [网址或文件]     测试看板与持仓，默认 dist/index.html
./deploy.sh deploy                   运行离线校验、构建并切换网站版本
./deploy.sh update [--source-only] [--refresh-history]
                                    联网更新，默认同步在用站点
./deploy.sh recheck-pdf              重新下载和核对本期公告
HELP
}

action=${1:-help}
if (( $# )); then shift; fi
case "$action" in
    help|-h|--help) usage; exit 0 ;;
    setup|build|deploy|test|recheck-pdf) (( $# == 0 )) || { usage >&2; exit 2; } ;;
    browser) (( $# <= 1 )) || { usage >&2; exit 2; } ;;
    update)
        dest=(--deploy "$home/current")
        options=()
        for arg in "$@"; do
            case "$arg" in
                --source-only) dest=() ;;
                --refresh-history) options+=(--refresh-history) ;;
                *) usage >&2; exit 2 ;;
            esac
        done ;;
    *) usage >&2; exit 2 ;;
esac

mkdir -p logs
exec 9>logs/linux.lock
flock -n 9 || { echo '已有构建、测试或更新正在运行，请稍后重试。' >&2; exit 1; }

run_tests() {
    "$python" -B -m unittest discover -s tests -v
}

run_update() {
    local log
    log="logs/update-$(TZ=Asia/Shanghai date +%Y-%m).log"
    {
        echo "=== $(TZ=Asia/Shanghai date -Is) $action ==="
        "$python" -Bu "$@"
    } 2>&1 | tee -a "$log"
}

case "$action" in
    setup)
        node -e 'const [major, minor] = process.versions.node.split(".").map(Number)
          if (!(major === 20 && minor >= 19 || major === 22 && minor >= 12 || major > 22)) {
            console.error("需要 Node.js 20.19+ 或 22.12+，推荐 24。"); process.exit(1)
          }'
        python3 -c 'import sys; sys.version_info >= (3, 11) or sys.exit("需要 Python 3.11+")'
        python3 -m venv .venv
        "$python" -m pip install --disable-pip-version-check -r requirements.txt
        npm ci --no-audit --no-fund ;;
    build) npm run build ;;
    test) run_tests ;;
    browser) ASHARE_TEST_URL="${1:-${ASHARE_TEST_URL:-}}" npm run test:browser ;;
    deploy)
        umask 022
        run_tests
        npm run build
        "$python" -B scripts/deploy.py "$home" ;;
    update) run_update scripts/update.py "${dest[@]}" "${options[@]}" ;;
    recheck-pdf) run_update scripts/audit_pdf.py --force ;;
esac
