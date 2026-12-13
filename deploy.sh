#!/usr/bin/env bash
# 构建、发布和数据更新都在容器中进行，仅 web 常驻。
set -euo pipefail
cd -- "$(dirname -- "${BASH_SOURCE[0]}")"
home=${ASHARE_HOME:-/data00/ashare-dividends}
dc=(docker compose)
usage() {
    cat <<'HELP'
./deploy.sh deploy                构建镜像、测试、发布并启动网站
./deploy.sh start|stop|restart    启动、停止或重启网站
./deploy.sh status|logs|down      查看状态、最近日志或移除容器和网络
./deploy.sh setup                 预构建网页、前端和 Python 镜像
./deploy.sh build                 生成可离线使用的 dist/
./deploy.sh test                  离线复算快照并运行 Python 测试
./deploy.sh browser [网址或文件]  浏览器回归测试，默认 dist/index.html
./deploy.sh update [--source-only] [--refresh-history]
                                  联网更新，默认同步当前站点
./deploy.sh recheck-pdf            重新下载和核对本期公告
HELP
}

action=${1:-help}
if (( $# )); then shift; fi
case "$action" in
    help|-h|--help) usage; exit 0 ;;
    setup|build|deploy|test|recheck-pdf|start|stop|restart|status|logs|down)
        (( $# == 0 )) || { usage >&2; exit 2; } ;;
    browser) (( $# <= 1 )) || { usage >&2; exit 2; } ;;
    update)
        dest=(--deploy /srv/site/current)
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

start_site() {
    if [[ ! -s "$home/current/index.html" || ! -s "$home/current/snapshot.js" ]]; then
        echo '请先运行 ./deploy.sh deploy 初始化站点。' >&2
        exit 1
    fi
    "${dc[@]}" up -d --wait --wait-timeout 60 web
}

# 运维命令不触发数据更新，也不依赖构建工具。
case "$action" in
    status) exec "${dc[@]}" ps -a ;;
    logs) exec "${dc[@]}" logs --tail 100 web ;;
    stop) exec "${dc[@]}" stop web ;;
    start) start_site; exit 0 ;;
    restart) "${dc[@]}" restart web; start_site; exit 0 ;;
esac

mkdir -p logs
exec 9>logs/deploy.lock
flock -n 9 || { echo '已有构建、测试或更新正在运行，请稍后重试。' >&2; exit 1; }

run_job() {
    "${dc[@]}" run --rm --no-deps -T "$@"
}
run_tests() {
    run_job tools -m unittest discover -s tests -v
}
run_update() {
    local log
    log="logs/update-$(TZ=Asia/Shanghai date +%Y-%m).log"
    {
        echo "=== $(TZ=Asia/Shanghai date -Is) $action ==="
        run_job tools "$@"
    } 2>&1 | tee -a "$log"
}

case "$action" in
    setup) "${dc[@]}" build web frontend tools ;;
    build) "${dc[@]}" build frontend; run_job frontend ;;
    test) run_tests ;;
    browser)
        export ASHARE_TEST_URL="${1:-${ASHARE_TEST_URL:-dist/index.html}}"
        "${dc[@]}" build browser
        run_job browser ;;
    deploy)
        umask 022
        "${dc[@]}" build web frontend tools
        run_tests
        run_job frontend
        run_job tools scripts/deploy.py /srv/site
        start_site ;;
    update) run_update scripts/update.py "${dest[@]}" "${options[@]}" ;;
    recheck-pdf) run_update scripts/audit_pdf.py --force ;;
    down) "${dc[@]}" down ;;
esac
