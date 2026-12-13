# Linux 部署与维护

以下命令在 Ubuntu 24.04 的 Bash 中以 root 运行。站点监听 TCP 8888。浏览器只需访问 Nginx，查看已有快照不依赖 Node、Python 或外部行情服务。

| 项目 | 默认位置 |
| --- | --- |
| 源码与数据采集 | `/data00/source/ashare-dividends` |
| 发布版本 | `/data00/ashare-dividends/releases/<UTC 时间戳>/` |
| Nginx 站点根目录 | `/data00/ashare-dividends/current`，指向当前版本 |
| Web 配置 | `/etc/nginx/conf.d/ashare-dividends.conf` |
| 可选更新服务 | `ashare-dividends-update.service` 和同名 `.timer` |

## 1. 准备依赖

在检出的 Linux 分支中操作。需要 Python 3.11 及以上、venv、Node.js 和 npm。推荐 Node 24。若已安装兼容版本，可跳过 Node 下载步骤。

```bash
cd /data00/source/ashare-dividends
apt-get update
apt-get install -y nginx python3-venv curl ca-certificates xz-utils util-linux
```

在 x86-64 上可把 Node 放到仓库内，避免修改系统版本。以下命令下载指定版本并核对官方 SHA-256 文件。`.tools/` 不进入 Git。

```bash
(
  set -euo pipefail
  version=v24.24.0
  archive="node-$version-linux-x64.tar.xz"
  url="https://nodejs.org/dist/$version"
  target="$PWD/.tools/node"
  mkdir -p "$target" /data00/tmp/codex
  cd "$(mktemp -d /data00/tmp/codex/ashare-node.XXXXXXXX)"
  curl -fsSLO "$url/$archive"
  curl -fsSL "$url/SHASUMS256.txt" | grep -F "  $archive" | sha256sum -c -
  tar --no-same-owner -xJf "$archive" --strip-components=1 -C "$target"
)
```

## 2. 构建和启动

确认 8888 端口空闲。若机器已经提供其他站点，保留原有配置，只添加本项目的配置文件。

```bash
cd /data00/source/ashare-dividends
./deploy.sh setup
./deploy.sh deploy
install -m 0644 deploy/nginx.conf /etc/nginx/conf.d/ashare-dividends.conf
nginx -t && systemctl enable --now nginx && systemctl reload nginx
```

`setup` 用 `.venv` 隔离 Python 依赖，用 `npm ci` 按锁文件安装前端依赖。部署会复算历史数据、执行测试、检查 TypeScript，再生成 `dist/`。更新前端时再次运行 `./deploy.sh deploy` 即可。依赖有变化时先运行 `setup`。

每次发布只复制 HTML、脚本、样式、图标和快照，完成后原子切换 `current`。构建不完整或收盘日比线上旧时，保留当前版本。旧版本留在 `releases/`。日常数据更新只替换在用版本中的快照，不创建新版本。

自定义目录时保持 `ASHARE_HOME` 环境变量、Nginx 的 `root` 和 systemd 的路径一致。例如 `ASHARE_HOME=/srv/dividends ./deploy.sh deploy` 对应 `root /srv/dividends/current;`。修改端口时同步修改外层转发。

## 3. 验证访问

```bash
systemctl is-active nginx
curl -fsSI http://127.0.0.1:8888/
curl -fsS --compressed http://127.0.0.1:8888/snapshot.js | cmp - public/snapshot.js
./deploy.sh browser http://127.0.0.1:8888/
```

首页应返回 HTTP 200，`cmp` 成功时无输出。浏览器测试会在独立上下文中验证筛选、CSV、历史走势、持仓和备份恢复。默认使用 `/usr/bin/google-chrome`，可用 `CHROME_BIN` 指定其他 Chromium 可执行文件。没有系统浏览器时，可运行以下命令安装 Playwright Chromium 及其依赖。

```bash
export PATH="$PWD/.tools/node/bin:$PATH"
./node_modules/.bin/playwright install --with-deps chromium
```

虚拟机部署时，在宿主机将 TCP 8888 映射到虚拟机的 8888。在使用 `vm-port-forward.service` 的主机上，保留 `/etc/default/vm-port-forward` 里既有的 `TCP_MAPS`，追加一项 `8888:<虚拟机 IPv4>:8888`，重启该服务。用另一台可达宿主机的电脑访问 `http://<宿主机 IPv4>:8888/`。虚拟机自身请使用回环地址。

站点默认使用内网 HTTP，无登录页。只向可信网络开放。请固定使用相同的协议、主机和端口，浏览器按这些信息区分存储。换地址或浏览器前先备份持仓。

## 收盘后定时更新

手动执行 `./deploy.sh update` 即可更新。定时器可选，安装后需要显式启用。按北京时间周一至周五 18:30 运行，不受服务器使用 UTC 的影响，关机期间错过的任务不补跑。程序仍会核验休市日的实际收盘日期。

```bash
cd /data00/source/ashare-dividends
install -m 0644 deploy/ashare-dividends-update.{service,timer} /etc/systemd/system/
systemctl daemon-reload
```

systemd 不读取交互式 Bash 的代理变量。若更新依赖代理，可在已配置代理的 shell 中把小写变量单独写入服务环境文件。以下命令适用于首次创建。已有文件时请合并设置，文件里每行一个 `变量=值`，不写 `export`。

```bash
(umask 077; set -C; printenv | grep -E '^(http_proxy|https_proxy|no_proxy)=' > /etc/default/ashare-dividends)
```

按需要执行对应命令。

```bash
systemctl enable --now ashare-dividends-update.timer  # 启用
systemctl list-timers --all ashare-dividends-update.timer  # 下次运行
journalctl -u ashare-dividends-update.service -n 60 --no-pager  # 最近结果
systemctl disable --now ashare-dividends-update.timer  # 停用
```

## 常见问题

| 现象 | 排查方法 |
| --- | --- |
| 虚拟机能打开、外部连不上 | 检查宿主机转发、来源范围、访问电脑到宿主机的网络，以及浏览器是否绕过内网代理 |
| 页面能打开但快照加载失败 | 请求 `/snapshot.js`，检查 Nginx 错误日志、目录遍历权限及文件读权限 |
| 更新失败 | 查看 `logs/update-YYYY-MM.log` 中的股票代码、日期和来源链接。公告格式变化时核实原件，保留上一份已验证数据 |
| 需要恢复旧版页面 | 用 `readlink -f /data00/ashare-dividends/current` 查看在用版本。确认旧版快照日期并暂停更新后，使用下方命令切换 |

恢复时把 `版本目录名` 换成已核对的目录名。切换不改仓库数据，完成后重新检查页面收盘日。

```bash
(
  set -eu
  cd /data00/ashare-dividends
  version='版本目录名'
  test -s "releases/$version/index.html"
  test -s "releases/$version/snapshot.js"
  ln -s "releases/$version" .rollback
  mv -Tf .rollback current
)
```
