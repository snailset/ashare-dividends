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
./deploy.sh backup                在线备份数据库并检查备份完整性
./deploy.sh e2e                   用临时数据库验证登录、保存和跨浏览器读取
./deploy.sh build                 生成可离线使用的 dist/
./deploy.sh test                  离线复算快照并运行服务端和 Python 测试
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
    setup|build|deploy|test|recheck-pdf|e2e|backup|start|stop|restart|status|logs|down)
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

prepare_database() {
    local dir="$home/database"
    if [[ -L "$dir" ]]; then
        echo '数据库目录不能是软链接。' >&2
        exit 1
    fi
    install -d -m 0700 -o 10001 -g 10001 "$dir"
}

start_site() {
    if [[ ! -s "$home/current/index.html" || ! -s "$home/current/snapshot.js" ]]; then
        echo '请先运行 ./deploy.sh deploy 初始化站点。' >&2
        exit 1
    fi
    prepare_database
    "${dc[@]}" up -d --wait --wait-timeout 60 web
}

# 运维命令不触发数据更新，也不依赖构建工具。
case "$action" in
    status) exec "${dc[@]}" ps -a ;;
    backup) exec "${dc[@]}" exec -T web node backup.mjs ;;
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
    run_job api-test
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

# 启动独立 Web 实例，只挂载构建产物。测试数据库与容器一起销毁。
run_e2e() (
    "${dc[@]}" build frontend web browser
    run_job frontend
    local cid port
    cid=$(docker run -d --rm --read-only --tmpfs /data00/tmp/codex:mode=1777 \
        -v "$PWD/dist:/srv/site/current:ro" -e ASHARE_TEST_SERVER=1 \
        -p 127.0.0.1::8888 ashare-web:local)
    trap 'docker stop "$cid" >/dev/null' EXIT
    port=$(docker port "$cid" 8888/tcp)
    export ASHARE_E2E=1 ASHARE_TEST_URL="http://$port/"
    run_job browser
)

case "$action" in
    e2e) run_e2e ;;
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
