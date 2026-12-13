# Docker Compose 部署与维护

网页由 `ashare-dividends` 容器中的 Nginx 提供，默认端口为 8888。日常只有这一个容器常驻。前端构建、行情更新、数据核验和浏览器回归测试结束后，Compose 自动移除相应的任务容器。虚拟机无需安装 Nginx、Node.js、Python 或 Chrome 来运行本项目。

## 首次部署

在可使用 Docker 的 Linux 账户下运行。以下示例使用 Ubuntu 24.04、Bash 和 Compose v2，账户需有权写入仓库及发布目录。已有 Docker Engine、Buildx 和 Compose 时可跳过安装。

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

在仓库内也可以使用 `./deploy.sh stop`、`start`、`restart`、`status` 和 `logs`。`./deploy.sh down` 会移除容器和项目网络，保留发布目录和历史档案。此时用 `./deploy.sh start` 重建容器。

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

日常更新无需重启网页，也不会启动已停止的网页容器。更新任务与部署共用文件锁。浏览器测试首次运行会构建含 Chromium 和中文字体的独立镜像。客户端持仓、自选和策略保存在浏览器里，换协议、地址或端口前请先备份。

本项目不安装自动更新任务。需要定时更新时，可在已有调度器中按北京时间周一至周五 18:30 运行 `/data00/source/ashare-dividends/deploy.sh update`，并确保任务用户有 Docker 权限和所需的代理环境。

## 端口与网络

- 默认 `ASHARE_PORT=8888`、`ASHARE_HOME=/data00/ashare-dividends`。需要更改时在调用脚本前导出变量，并在后续操作中保持一致。更换目录后重新部署。
- 使用虚拟机时，将宿主机 TCP 端口转发到虚拟机的 `ASHARE_PORT`。现有 `vm-port-forward.service` 支持在 `TCP_MAPS` 中追加 `8888:<虚拟机 IPv4>:8888`。客户端访问 `http://<宿主机 IPv4>:8888/`。虚拟机内使用回环地址验证。
- 站点采用 HTTP，无登录页，建议仅向可信网络开放。不要把 Docker 守护进程端口映射给客户端。
- 拉取基础镜像使用 Docker 守护进程的网络配置。构建和更新任务读取调用环境的 `http_proxy`、`https_proxy`、`no_proxy`，无需把代理地址写进 Git。定时任务应单独配置这些变量。

## 故障排查与回退

```bash
./deploy.sh status
./deploy.sh logs
docker inspect -f '{{.HostConfig.RestartPolicy.Name}} {{.State.Health.Status}}' ashare-dividends
curl -fsS --compressed http://127.0.0.1:8888/snapshot.js | cmp - public/snapshot.js
```

默认更新后 `cmp` 应无输出。若只更新了仓库或回退了版本，两份快照可能不同。虚拟机内能访问但外部连不上时检查宿主机端口映射、内网路由和客户端代理。

需要回退网页时，先确认没有其他部署或更新正在运行。将下方的 `版本目录名` 替换成已核对的版本。切换仅影响在线页面和所用快照，不会修改仓库数据。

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
