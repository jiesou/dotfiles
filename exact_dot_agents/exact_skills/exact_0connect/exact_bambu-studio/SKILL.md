---
name: bambu-studio
description: USE when need Bambu Studio CLI for slicing and printing
disable-model-invocation: true
---

# Bambu Studio

直接用 `bambu-studio`。

详见 `bambu-studio -h` 与 [Command-Line Usage](https://github.com/bambulab/BambuStudio/wiki/Command-Line-Usage)

## 切片与预览

- **不要手拼 `system/BBL/*.json` 调 `bambu-studio`**（官方系统预设是差分 JSON，拆了 `inherits` 与 `include` 模板且默认 `Cool Plate` / `200°C PLA`，直接传给原生 CLI 会静默退化导致炒面）。
- 统一用 `scripts/bambu-slice.py`（详见 `-h`，自动展平预设、注入热床类型，并校验官方 `result.json` / `slice_info.config` 告警与安全红线；额外参数自动透传给 `bambu-studio`）。
- **切片前先核对实际安装的喷嘴口径**（看机器/问用户，不要默认 0.4）：machine、process、filament 三个预设都要选对应口径的（如 0.6 喷嘴用 `Bambu Lab A1 0.6 nozzle` 机型 + `... @BBL A1 0.6 nozzle` 工艺预设），口径对不上就是错版，必须重切，不能直接开打。
- **一律传绝对路径**：走 `systemd-run` 时不继承 cwd；`/tmp` 已全局对 flatpak 放开。
- **双色/多挤出头 3MF**：`--load-filament-ids` 只对裸 STL/OBJ 生效、对 `.3mf` 无效；`--assemble` 会把每个 STL 先 `ensure_on_bed()` 压到 Z=0。多体 `.3mf` 应改包内 `Metadata/model_settings.config` 对应 `<part>` 的 `<metadata key="extruder" value="2"/>`（1-based AMS 槽位），再用 `scripts/bambu-slice.py` 切。
- **摆件朝向**：平的外表面贴床、型腔朝上。底壳原样；顶盖必须 `--rotate-x 180`（否则 16 mm 高空整片架桥）。
- **多角度看刀路图**：用 `uvx gcode-viewer /abs/plate_1.gcode -e /abs/out.png --camera <isometric|front|side|top> -r 1600x1600 --color-mode height --no-bed` 至少从 `isometric`、`front`、`side`、`top`（必要时加 `--camera-azimuth 225 --camera-elevation -15` 看底面/悬垂）逐张检查贴床、桥接与悬垂角度。注意 `gcode-viewer` 默认网格写死 `250×210 mm`，实际是否超出 A1 `256×256` 热床以 `bambu-slice.py` 的 `result.json` 边界校验为准。

## 打印机监控与发送

直接看 `scripts/bambu-send.py -h`（自动从 `BambuStudio.conf` 读 access code，不传 `--ip` 时自动解密 `BambuNetworkEngine.conf` 走 CN 云端）。

- **开打前 check list**：
  1. 核对实际安装的喷嘴口径与切片预设口径一致（见「切片与预览」第 2 条）。
  2. bambu studio 切片后无报错 WARN
  3. 以省料为导向，核对切片结果（`Metadata/slice_info.config` / gcode 头部）的总耗材用量——**总消耗超过 100 g 必须人工再次确认**后才能开打。
  4. 用 `scripts/bambu-send.py camera --ip <IP> /tmp/bed.jpg` 看图确认热床干净无残留，再 `upload` / `print`。
- **开打后值守监督**：
  - 开打后主动询问用户**是否需要守着打印**。
  - 若需要守着，派一个后台子代理持续轮巡监督，提示词一句话：每 60 秒唤醒一次，执行 `status` 与 `camera` 拍图检查画面；无异常则继续下一轮 60 秒休眠，直到 `FINISH`；**一旦发现问题立即暂停并汇报**。但同时不轻易停，瑕疵可接受，许多小问题实际上可以多打几层自己盖上去，确定过了很久情况也没有好转，或者情况继续恶化，立即暂停。**仅主代理派发这一级子代理；被派者禁止再派任何子代理（包括因加载本 skill 而重复派发），自己直接轮巡到底**；巡检画面黑且 `light=off` 时先开自带 LED 看图，打印完成 `FINISH` 后把 LED 关掉（`bambulabs_api` 的 `turn_light_on()` / `turn_light_off()`）
- **硬约束**：A1 保持固件 `01.03.30.01` 不升级（防丢失未签名 LAN 命令）；**严禁** logout 或删 `BambuNetworkEngine.conf`（会服务端吊销 token）；`camera` 需机屏开启 LAN Mode Liveview。

## SD 卡（FTPS）

云端只会显示云端绑定的机器，LAN 机器（如 A1）不在线也不影响走局域网。**注意休眠唤醒**：A1 待机休眠时 WiFi 省电可能丢弃首包，短超时（`0.6 s`）单次扫 8883 或单次 `ping -c 1` 容易误判离线；先多发几个 ICMP ping（如 `ping -c 3 -W 2 192.168.11.237` 或全网段 ping 唤醒）再扫 8883（超时 `>= 1.5 s` 或重试 2 次）：

```bash
python3 -c 'import socket,concurrent.futures as c
def p(i):
    for _ in range(2):
        try: socket.create_connection((f"192.168.11.{i}",8883),1.5); return i
        except Exception: pass
print([r for r in c.ThreadPoolExecutor(128).map(p,range(1,255)) if r])'
```

取 access code 后用 curl 走隐式 FTPS（`ftplib` 的隐式 TLS 处理麻烦，curl 一行搞定）：

```bash
IP=192.168.11.237
CODE=$(jq -r '.access_code[]' ~/.var/app/com.bambulab.BambuStudio/config/BambuStudio/BambuStudio.conf | head -1)
curl -sk --ftp-ssl --list-only "ftps://bblp:$CODE@$IP/"          # 列目录
curl -sk --ftp-ssl -o out.avi "ftps://bblp:$CODE@$IP/ipcam/<file>" # 下载
```

- **目录**：`/` 是历史任务 `*.gcode.3mf`；`/ipcam/ipcam-record.YYYY-MM-DD_HH-MM-SS.N.avi` 是机内摄像头分片录像（MJPEG 1536x1080 5fps，一片约 9 min / 135 MB，按时间排序，只保留最近几天）；`/timelapse` 通常为空（要机屏开 timelapse）；`/recorder/*.bin` 是加密的 AI 检测快照，读不了；`/logger/*.log` 可读。
- **没有断点续传**：服务端只接受 `REST 0`，`--range 100-` 直接 `curl: (31) Could not use REST`。`--range 0-1258000` 能取头部片段，这是低成本抽帧定位失败时刻的办法。断开只能整片重拉。
- **慢且不可并发加速**：实测 ~240 KB/s，多连接不叠加（瓶颈在机器 SD/WiFi），一片 9 min 的录像要拉 ~9 min。下载放 tmux 里跑，别占用工具超时。
- **复盘流程**：`bambu-send.py status --ip $IP` 看 state/剩余；`camera --ip $IP x.jpg` 看现状；列 `/ipcam/` 最新的几片，各取 1.2 MB 头部 `ffmpeg -ss 1 -i head.avi -frames:v 1 -y y.jpg` 抽帧对比，定位开始散丝的分片；确认后再整片下载、`ffmpeg -f concat` 合成 mp4。
