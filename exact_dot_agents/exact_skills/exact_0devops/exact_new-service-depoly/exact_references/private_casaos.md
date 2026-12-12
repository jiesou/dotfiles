# 小主机 CasaOS: Docker Compose

## 主机与连接

- 家里小主机 = WSC 家 PVE Ubuntu LXC / CasaOS
- 磁盘只有 16G；拉大镜像或大体积数据前先看 `df -h /`
- chenPC 路的 uvx/npx/brew、user systemd unit 规则不适用于本机

## 落位

- **CasaOS 托管 App：compose 在 `/var/lib/casaos/apps/<appid>/docker-compose.yml`**（权限 600），应用数据 bind 到 `/DATA/AppData/<appid>/...`
- 随时复核：`docker compose ls` 的 CONFIG FILES 列，或 `docker ps` 看 label `com.docker.compose.project.working_dir` / `com.docker.compose.project.config_files`

## 选型

按这个顺序，命中即停：

1. CasaOS 应用商店已有该应用：先 `casaos-cli app-management search` 找，命中走托管路径安装，做必要修改
2. 上游有官方 `docker-compose.yml` 或 Docker 镜像：自己写 compose 文件，走托管路径安装
3. 需要源码构建、本地改代码的开发项目：走下面的手工路径

## 手工 Legacy 路径（默认，省事）

- 本机已有先例：`/root/services/<name>/docker-compose.yml`（可加 `docker-compose.override.yml`、`.env`），如 StuHomeSchoolSurvey-remote；用 `${VAR:-默认值}` 展开环境变量、数据放服务目录内（如 `./data`）、`restart: unless-stopped`
- 不进 CasaOS UI，由 docker 自身随开机自启拉起
- 适用：有源码/build、需要 override 或本地改动的开发项目；普通现成服务不要走这条
- 更新在服务目录里：`docker compose pull` 后 `docker compose up -d`；数据别和托管 App 的 `/DATA/AppData/<appid>/` 混着放

## 托管路径（WebUI上可漂亮呈现）

- 写 compose 前先对照任意一个现有的 `/var/lib/casaos/apps/<id>/docker-compose.yml`（如 openlist）写法：`name`、`services`、`container_name`、`image`、`ports`、`restart: unless-stopped`、数据 bind 到 `/DATA/AppData/<appid>/...`，末尾 `x-casaos` 元信息块（含 `main`、`index`、`port_map`、`title` 等）
- 端口先查重：`docker ps` 的端口列、`ss -tlnp`，别和已托管 App 撞 published 端口
- 先 dry-run：`casaos-cli app-management install -d -f <compose文件>`，看结果没问题再正式装
- 正式安装：`casaos-cli app-management install -f <compose文件>`；装完 compose 由 CasaOS 落到 `/var/lib/casaos/apps/<appid>/docker-compose.yml` 并登记进 CasaOS。**不要徒手往该目录丢文件夹冒充已安装 App**（CasaOS 有登记状态，徒手放不会被 UI 纳管）
- 日常操作统一走 `casaos-cli app-management`：`list apps` 看已装、`apply <appid> -f <新compose文件>` 改配置更新、`start|stop|restart <appid>` 启停、`logs <appid>` 看日志

## 排查

- `docker compose ls` 先确认目标 App 的 CONFIG FILES 指向哪个源文件，再改那个文件（托管 App 改配置用 `apply`，不要直接改 `/var/lib/casaos/apps/...` 后期望 CasaOS 同步）

