# Docker Compose 部署与维护

网页和个人数据接口由 `ashare-dividends` 容器中的 Node.js 提供，默认端口为 8888。日常只有这一个容器常驻。前端构建、行情更新、数据核验和浏览器回归测试结束后，Compose 自动移除相应的任务容器。虚拟机无需安装 Nginx、Node.js、Python 或 Chrome 来运行本项目。

## 首次部署

示例环境为 Ubuntu 24.04、Bash 和 Compose v2。请以 root 账户执行，首次部署会给独立的数据库目录设置属主及权限。已有 Docker Engine、Buildx 和 Compose 时可跳过安装。

```bash
apt-get update
apt-get install -y docker.io docker-compose-v2 docker-buildx util-linux
systemctl enable --now docker
docker compose version
```

先发布一次站点。单独运行 `docker compose up -d` 只负责管理网页容器，不能代替首次构建。

```bash
cd /data00/source/ashare-dividends
./deploy.sh deploy
./deploy.sh status
curl -fsSI http://127.0.0.1:8888/
```

状态应为 `healthy`，首页应返回 HTTP 200。发布会构建镜像、运行离线测试、导出前端、校验快照日期和资源，再切换版本并启动网页。依赖或前端有变动时，重新执行 `./deploy.sh deploy`。

## 启停和开机恢复

以下命令可以在虚拟机任意目录执行。

```bash
docker stop ashare-dividends
docker start ashare-dividends
docker restart ashare-dividends
docker logs --tail 50 ashare-dividends
```

重启策略为 `unless-stopped`。若网站原本在运行，Docker 随虚拟机开机启动后会恢复它。手动停止的容器会保持停止，直到再次启动。无需另建拉起网站的系统服务。使用独立数据盘时，确保 Docker 启动前已挂载 `/data00`。

在仓库内也可以使用 `./deploy.sh stop`、`start`、`restart`、`status` 和 `logs`。`./deploy.sh down` 会移除容器和项目网络，保留发布目录、历史档案和 SQLite 数据库。此时用 `./deploy.sh start` 重建容器。

## 数据与版本

| 位置 | 容器如何使用 |
| --- | --- |
| `/data00/ashare-dividends/current` | 指向当前版本。网页容器以只读方式挂载上层目录，能看到快照原子替换和版本切换 |
| `/data00/ashare-dividends/releases/` | 各次发布的静态文件，目录名为 UTC 时间戳 |
| 仓库中的 `public/`、`data/`、`audit/` | Python 容器写入快照、历史档案和核验证据。网页容器不挂载这些源码目录 |
| 仓库中的 `dist/` | 前端容器导出的离线版，只在构建或部署时生成 |
| 仓库中的 `logs/update-YYYY-MM.log` | 按北京时间记录更新和公告核验结果 |

```bash
./deploy.sh update                    # 联网更新仓库和在用站点
./deploy.sh update --source-only      # 先更新仓库，确认后用 deploy 发布
./deploy.sh test                      # 独立运行 Python 校验
./deploy.sh browser http://127.0.0.1:8888/  # 在线回归
./deploy.sh browser                   # 离线回归，使用 dist/index.html
```

日常更新无需重启网页，也不会启动已停止的网页容器。更新任务与部署共用文件锁。浏览器测试首次运行会构建含 Chromium 和中文字体的独立镜像。个人数据迁移和 JSON 导入方法见 [首次登录和迁移](../README.md#首次登录和迁移)。

本项目不安装自动更新任务。需要定时更新时，可在已有调度器中按北京时间周一至周五 18:30 运行 `/data00/source/ashare-dividends/deploy.sh update`，并确保任务用户有 Docker 权限和所需的代理环境。

## SQLite 数据库与备份

网站仍使用一个常驻容器。Node.js 同时提供静态资源和同源 `/api/` 接口。网页目录以只读方式挂载，另把 `$ASHARE_HOME/database/` 读写挂载到容器内的 `/database/`。目录属主为 UID/GID 10001，权限为 0700。行情容器在该位置使用空的临时挂载，无法通过发布目录读取个人数据库。

| 表 | 内容 |
| --- | --- |
| `users` | 账号、随机盐和 scrypt 密码摘要 |
| `sessions` | 随机会话令牌的摘要、用户 ID 和到期时间。会话有效期 30 天，退出时撤销当前会话 |
| `user_state` | 每个账号一条记录，持仓、自选和策略各占一个 JSON 字段，共用递增版本号 |
| `user_imports` | 按账号记录已迁移数据的摘要，避免重复导入 |

每次保存都核对当前会话、用户名和数据版本。迁移在同一 SQLite 事务里合并三类数据并记录摘要。单次提交上限为 8 MiB。存储目录与 `current` 和 `releases/` 分离，发布、回退前端、停止或删除容器都不会删除数据库。

### 在线备份

```bash
cd /data00/source/ashare-dividends
./deploy.sh backup
```

命令要求网页容器正在运行，使用 SQLite 在线备份接口，清除备份中的登录会话并检查完整性。输出的 `/database/backups/` 对应虚拟机的 `/data00/ashare-dividends/database/backups/`。运行中可能还有 `dividends.db-wal` 和 `dividends.db-shm`，不要只复制主文件作为在线备份。备份包含所有账号及持仓，请限制访问并单独保管。默认没有自动备份任务。

### 从备份恢复

恢复会把**所有账号**的记录回退到备份时刻。先运行一次在线备份，确认目标文件及时间，再停止容器。以下示例使用默认目录，并将原数据库及其辅助文件保留在独立子目录。恢复后需重新登录。

```bash
(
  set -eu
  cd /data00/source/ashare-dividends
  db="${ASHARE_HOME:-/data00/ashare-dividends}/database"
  backup="$db/backups/替换为备份文件名.db"
  test -s "$backup"
  ./deploy.sh stop
  previous="$db/before-restore-$(date -u +%Y%m%dT%H%M%SZ)"
  mkdir -m 0700 "$previous"
  for name in dividends.db dividends.db-wal dividends.db-shm; do
    if test -e "$db/$name"; then mv "$db/$name" "$previous/"; fi
  done
  install -o 10001 -g 10001 -m 0600 "$backup" "$db/dividends.db"
  ./deploy.sh start
)
```

### 验证个人数据

```bash
./deploy.sh test
./deploy.sh e2e
curl -fsS http://127.0.0.1:8888/api/health
```

`test` 在临时数据库中验证接口、账号隔离、合并、并发冲突和失败回滚，还会复算行情。`e2e` 只对回环地址上的独立服务写入合成数据，使用随容器销毁的测试库，验证新建账号、跨浏览器读取、迁移和异常处理。普通 `browser http://127.0.0.1:8888/` 只读检查实际网页。正式环境的健康接口返回 `{"ok":true,"e2e":false}`。

## 端口与网络

- 默认 `ASHARE_PORT=8888`、`ASHARE_HOME=/data00/ashare-dividends`。需要更改时在调用脚本前导出变量，并在后续操作中保持一致。更换目录后重新部署。
- 使用虚拟机时，将宿主机 TCP 端口转发到虚拟机的 `ASHARE_PORT`。现有 `vm-port-forward.service` 支持在 `TCP_MAPS` 中追加 `8888:<虚拟机 IPv4>:8888`。客户端访问 `http://<宿主机 IPv4>:8888/`。虚拟机内使用回环地址验证。
- 默认用内网 HTTP，访问者可自行注册，只能读写自己账号的数据。HTTP 不加密密码、会话或持仓，只适用于可信网络，请使用独立密码。若在前方配置 HTTPS 反向代理，需保留外部 Host（包括非默认端口），并在部署前导出 `ASHARE_HTTPS=1` 使服务检查 HTTPS 来源并设置 Secure Cookie。不要把 Docker 守护进程端口映射给客户端。
- 拉取基础镜像使用 Docker 守护进程的网络配置。构建和更新任务读取调用环境的 `http_proxy`、`https_proxy`、`no_proxy`，无需把代理地址写进 Git。定时任务应单独配置这些变量。

## 故障排查与回退

```bash
./deploy.sh status
./deploy.sh logs
docker inspect -f '{{.HostConfig.RestartPolicy.Name}} {{.State.Health.Status}}' ashare-dividends
curl -fsS --compressed http://127.0.0.1:8888/snapshot.js | cmp - public/snapshot.js
```

默认更新后 `cmp` 应无输出。若只更新了仓库或回退了版本，两份快照可能不同。虚拟机内能访问但外部连不上时检查宿主机端口映射、内网路由和客户端代理。

需要回退网页时，先确认没有其他部署或更新正在运行。将下方的 `版本目录名` 替换成已核对的版本。切换仅影响网页和快照，不回退镜像与数据库。只使用兼容当前接口的网页版本。

```bash
(
  set -eu
  cd "${ASHARE_HOME:-/data00/ashare-dividends}"
  version='版本目录名'
  test -s "releases/$version/index.html"
  test -s "releases/$version/snapshot.js"
  ln -s "releases/$version" .rollback
  mv -Tf .rollback current
)
```
