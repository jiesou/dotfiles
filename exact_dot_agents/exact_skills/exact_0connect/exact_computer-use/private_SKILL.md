---
name: computer-use
description: 控制用户的 Linux 桌面（截屏、点击、拖拽、键盘、窗口控制）。USE when you need to control the user's own Linux Desktop.
disable-model-invocation: true
---

# Computer Use

## Route A: CLI (default)

包装器 `~/.local/bin/computer-use-cli`（软链 `cu`），底层 `bunx mcporter@0.18.0`，配置与守护进程在 `~/.local/state/computer-use-cli/`，`keep-alive` 让 server 跨调用常驻。

```sh
computer-use-cli list cu --brief
computer-use-cli call cu.doctor
computer-use-cli call cu.screenshot app_id=<app_id> max_width=1200 --save-images ~/.local/state/computer-use-cli/shots
computer-use-cli call cu.click app_id=<app_id> relative=true x=600 y=22 screenshot_after=window
computer-use-cli call cu.drag start_x=.. start_y=.. end_x=.. end_y=..
computer-use-cli call cu.press_key app_id=<app_id> key=ctrl+z
computer-use-cli call cu.type_text app_id=<app_id> text='ascii only'
computer-use-cli call cu.list_windows
computer-use-cli call cu.activate_window app_id=<app_id>
computer-use-cli call cu.resize_window app_id=<app_id> width=1800 height=1050
computer-use-cli call cu.move_window app_id=<app_id> x=120 y=40
```

- 能拿到 a11y `element_index` 就用 `perform_action` / `set_value`；拿不到就直接 XY 坐标（更快，也没有 a11y 节点缺失的问题）。
- **优先按窗口操作，不截全屏**：`screenshot app_id=..` 返回 `cropped_to_window: true`，图就是该窗口（1:1，原点=窗口左上角）。`click`/`scroll` 传同一个窗口目标和 `relative=true` 时，`x`/`y` 就是这张窗口截图里的坐标（若预览被 `max_width` 缩小，先按 `scale` 把预览像素除回去）。与窗口在屏幕上的位置、被谁遮挡无关。
- `drag` 没有窗口目标参数也不吃 `relative`，只能用**桌面绝对坐标**（`list_windows` 的 `bounds.x/y` + 窗口内坐标）。
- `screenshot_after=window` 只回目标窗口的截图；`screen` 回全屏。
- 窗口位置/尺寸一变（移动、缩放、重开）窗口截图的相对坐标仍在同一套窗口内点，不受影响；但 `drag` 的绝对坐标要按新 `bounds` 重算。
- 改过 `COMPUTER_USE_LINUX_*` 环境变量后 `computer-use-cli daemon stop` 重载。

## Route B: MCP (explicit request only)

仅当用户明确要求 MCP 时，才切 `~/.dsh/profiles/web/cordis.patch.yml` 里的 `mcp-computer-use-linux`。

Turn ON:

```sh
sed -i '/- id: mcp-computer-use-linux/{n;n;s/disabled: true/disabled: false/}' ~/.dsh/profiles/web/cordis.patch.yml
```

Turn OFF（任务完成后问用户是否需要关，确认再执行）：

```sh
sed -i '/- id: mcp-computer-use-linux/{n;n;s/disabled: false/disabled: true/}' ~/.dsh/profiles/web/cordis.patch.yml
```

- HMR 原地生效，不用重启 DSH；开启后第一次调用是 `mcp__computer-use-linux__doctor`。
- 工具集与 CLI 的 `cu.*` 同源，用法与上面一致。

## 通用要点（两条路线都适用）

- 点击/按键是单向注入、没有回执：每个动作后截图或读 a11y 确认结果，别假设成功。
- 做动作前先 `list_windows`（或 `activate_window`）确认目标窗口存在且 `focused`；其它窗口可能抢焦点。
- GTK popover 选中「已选中项」不会自己关闭，会吞掉后续输入；用触发按钮再点一次关掉。
- 从沙盒 spawn GUI 应用常失败（flatpak 的 bwrap、`nohup` 被拦）；用 `tmux new -d` + `send-keys 'WAYLAND_DISPLAY=wayland-0 <cmd>'`。
- 一次 bash 里别串太多步（单步约 0.3s），避免撞执行超时留下半完成状态。

## 输入中文

本机是 0.7.72（0.7.31 备份在 `~/.local/state/computer-use-cli/bin-backup-0.7.31/`）。**不要走拼音**，按这个顺序：

1. 字段在 AT-SPI 里可编辑就 `set_value` 写 UTF-8。
2. 否则 `type_text text='中文……' paste_fallback=true`（走 GNOME portal 剪贴板；实测可用）。不带 `paste_fallback` 时它会拒发中文并提示改走 `set_value`。
3. 仅当前两条都不行才走输入法拼音：宿主机没有 `fcitx5-remote`，用 `flatpak run --command=fcitx5-remote org.fcitx.Fcitx5 -o` 切中文，送拼音后按空格上屏，再 `... -c` 切回。注意：中文态下 `type_text` 送的 ASCII 会被当拼音吃掉，输入文件名/URL/命令前先确认状态是英文（查询返回 `1`）。

版本注意：0.7.31 及更早的 `type_text` 对中文是静默丢弃、无报错。升级后须 `computer-use-cli daemon stop`。
