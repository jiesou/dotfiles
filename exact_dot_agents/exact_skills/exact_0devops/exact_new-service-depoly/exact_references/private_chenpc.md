# chenPC: systemd service

## 1. 选型

按这个顺序，命中即停：

1. uvx / npx 直接用（上游有 PyPI / npm 包）
2. `brew install`（没有 npm/PyPI 包，但有 formula/cask）
3. curl 静态链接二进制到 `~/.local/bin`（只有 GitHub release 静态链接二进制资产）

## 2. 落位

- 服务实体、源码、构建产物：`~/Documents/dev/services/<name>/`
- 单元：`~/.config/systemd/user/<name>.service`
- 常驻：`systemctl enable`
- 手动调用入口（默认不放）：`~/.local/bin/<name>` 软链到服务目录
- 按需唤醒：建立合理的 .socket + `systemd-socket-proxyd` .service
- 如果有手工 patch，严重坑点，则留部署说明（默认不写，必要时写）：`~/Documents/dev/services/<name>/AGENTS.md`，写清来源、基线 commit、构建命令、更新命令、运行参数、本机已知坑
- 密钥（默认不放，如有需要）：如上游已有 `*.env`则配 `EnvironmentFile=` ；否则直接内联 `Environment=` 写进 unit，unit 文件权限 600；不另起 env 文件

## 3. 写单元

按这个顺序，命中即停：

1. **上游官方 unit**（仓库里的 `*.service`、docs、install 脚本、release 资产）：复制过来，只做必要调整（路径、端口、EnvironmentFile）。
2. **复刻本机最相近的现有单元**：在 `~/.config/systemd/user/` 里找部署方式相同的那一个（npx / brew / 本地二进制 / socket 按需唤醒 / 纯脚本），照它的风格写。现有单元就是本机的风格基准，不要另起一套。
3. 都没有才从零写。

注意：

- 写 `Environment=PATH=/var/home/chen/.local/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/home/linuxbrew/.linuxbrew/bin:/home/linuxbrew/.linuxbrew/sbin`，不依赖登录 shell 的 PATH
- 长跑服务 `Restart=on-failure` + `RestartSec=5s`
- 可用 `/usr/bin/systemd-inhibit --what=idle --why="<name> is working"` 包住 ExecStart
- unit 文件里的 `%` 写成 `%%`

## 4. 自动更新

更新一律贴着「跑起来」发生，**不要为更新单独建 user timer**。

- npx：`ExecStart` 用 `--offline` 保证秒起；`ExecStartPost` 用 `systemd-run --user --collect --quiet` 跑一次联网的 `npx -y <pkg>@latest --version` 刷 `~/.npm/_npx` 缓存
- uvx：天生秒起，不需要额外动作
- brew：unit 里不写更新逻辑，交给 `brew upgrade`
- release 二进制：优先用上游自带的自更新（如 `magpie update`）；没有就在 unit 里内联一行（`ExecStartPre=` / `ExecStartPost=` + `/bin/bash -c '…'`）查 release → 下载 → 校验 → 原子替换。**内联优于单独脚本，严禁为了一个自动更新单独写放 sh 脚本！！**

## 5. 按需唤醒

现有的 `~/.config/systemd/user/opencode-*` 有一套 **按需唤醒** 逻辑

链路：`<name>-wake-on-demand.socket`（长期监听公网端口）→ proxy service（`systemd-socket-proxyd`，负责唤醒后端并转发）→ `<name>.service`（后端，监听内网端口）→ 空闲回收，收回到只剩 socket 在听。

注意：

- 只有 `.socket` 需要 enable，proxy service 不 enable
- proxy 确认后端真的起来了再转发
- 后端停了，proxy 跟着收
- 依赖声明指向的单元都存在
- 探测用的端口和后端监听端口是同一个
- 服务运行期间机器不休眠：用 `systemd-inhibit --what=idle` 挡住；服务退出后 inhibitor 消失，机器按 `idle-suspend-watchdog.service` 那套逻辑在 GNOME 设定的空闲超时后休眠
