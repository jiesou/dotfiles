---
name: bambu-studio
description: USE when need Bambu Studio CLI for slicing and printing
---

# Bambu Studio

直接用 `bambu-studio`。

详见 `bambu-studio -h` 与 [Command-Line Usage](https://github.com/bambulab/BambuStudio/wiki/Command-Line-Usage)

## 执行总则（先核对，后动作）

- 先读本 skill，再确认用户指定的参考 3MF、实际耗材预设、喷嘴口径、打印机 IP/序列号和目标零件。不得把交接记录、旧版 STL、旧切片文件或默认 Generic 预设当成用户当前目标。
- 每次发送前记录最终 3MF 绝对路径、参考配置路径、切片时间、关键参数和校验结果；旧文件不复用，除非重新核对配置。
- 任何 `pause`/`resume`/`stop`、速度档切换或 `print` 前，先用本地 LAN `status` 读取 `state/file/progress/remaining`。若已接近完成，禁止擅自暂停.
- “守着”就是实际值守：每分钟查 `status`，需要看床面时拍 `camera` 后实际读图判断。不能用只写日志的长循环、只拍不看或一条超过 10 分钟的阻塞命令冒充守着。
- 本机固定信息：A1 IP `192.168.11.237`，序列号 `03900D672417372`。默认走 LAN；不要动不动走云端；不要对用户要求之外做网段扫描。

## 切片与预览

- 不要手拼 `system/BBL/*.json` 调 `bambu-studio`：系统预设是差分 JSON，拆了 `inherits` 与 `include` 且默认 Cool Plate / 200°C PLA，直接传原生 CLI 会静默退化。
- 统一用 `scripts/bambu-slice.py`。路径一律传绝对路径 `/tmp/agents/...`；flatpak 拒绝 `/tmp` 根路径和 `~/.agents/...` 下的参考 3MF，参考文件先拷到 `/tmp/agents/` 再传。脚本/输出/临时目录统一在 `/tmp/agents`。
- 切片前核对实际喷嘴口径（看机器/问用户，不要默认 0.4）：machine、process、filament 都要对齐。打印前也要用机器状态或已确认信息核对。
- 裸 STL（坐标不在热床上）用 `--arrange 1 --ensure-on-bed`；本机 `--assemble` 会以 -100 退出，不使用。
- 按参考 3MF 切片：用 `--reference-3mf /abs/ref.3mf`。脚本只把参考 `project_settings.config` 中数值类键覆盖到同名预设，保留 `name`/`*_settings_id`/`from`/`type` 等身份字段；全量覆盖会报 `process not compatible with printer`（-17）。不要额外叠 `--load-settings`，否则报 `duplicate process config file`（-5）；需要叠加覆盖时把值烘进单个 process JSON，经 `--process` 传。
- 板件参考配置：`references/板件参考打印配置.3mf`，内嵌耗材指向用户预设 `R3D PETG @BBL A1`（255/255°C、范围 240–260°C、冲洗 255°C、热床首层 75°C/常规 70°C、flow 0.95、流量上限 10 mm³/s、风扇 30–50%、悬垂风扇 90%、回抽 0.4 mm）。用户说参考配置或 R3D 时优先这个文件，不拿交接记录或旧 Generic 预设代替。
- 若参考文件用了普通支撑而零件有弹簧/蛇形弹梁/细长悬空结构，不能照抄普通支撑：要按用户要求改成树状仅关键区域。做法是展平机型/工艺/耗材，按参考覆盖数值键后，显式写 `support_type=tree(auto)`、`support_critical_regions_only=1`（必要时 `support_on_build_plate_only=1`），再用 `--machine/--process/--filament` 显式传参切片，不加 `--reference-3mf`。R3D PETG 在用户预设目录，脚本会搜。
- 支撑类型必须在切片后检查：本机 gcode 用 `; FEATURE:` 标记，不是 `;TYPE:`。统计各 FEATURE 的挤出量 E、XYZ 范围和 XY 聚类；E 有 `E.02782` 这种无前导 0 写法，正则用 `-?[\d.]+`。弹簧/弹梁槽里不得有支撑柱；从 `Support` 占比和最高 Z 判断支撑是否拉满。总克数不能替代支撑落点检查。
- **刀路视觉门禁（强制，未通过禁止 `print`）**：切片后必须实际上打开并读图检查刀路，不能只看 `AUDIT OK`、总克数或配置 diff。用 `gcode-viewer` 的 `--color-mode feature` 至少渲染 `isometric`、`top`、`front`、`side`，并渲染首层/前几层；必要时用 Bambu Studio `--export-png` 导出切片预览、PIL 裁切放大或提高分辨率，直到能看清每个关键细节特征：孔/沉头、槽、燕尾/卡扣、薄壁、悬空面、文字、支撑落点和逐件/逐层顺序。若 `gcode-viewer` 把 Bambu 特征显示为 Unknown、只剩剪影、首层空白或细节糊成一片，必须换预览方式或加裁切/分层图看清；看不清就停下修图或重切，不准凭统计猜测开打。
- **支撑堵细节即失败**：若刀路图或 FEATURE 统计显示支撑进入孔、槽、燕尾沟、弹簧/弹梁间隙、卡扣间隙等细节区域，或支撑把细节填满/堆住，不能直接开打。先改为树状关键区域支撑并重切：`support_type=tree(auto)`、`support_critical_regions_only=1`，需要时 `support_on_build_plate_only=1`；重切后再次读图确认支撑只落在可接受的牺牲/悬空区域，细节区域无支撑柱、无填充遮挡。普通支撑尤其禁止未检查就照抄到有弹簧、蛇形弹梁、细长悬空或精细槽孔的零件上。
- **看清刀路的实操办法**：Bambu 的 `; FEATURE:` 在 `gcode-viewer` 里常显示成 Unknown，`--color-mode feature` 只剩剪影，不要据此判断。优先用 `--color-mode flow`（其次 `speed`）的 top/isometric 图看挤出线条和细节空洞，再用 PIL 把单个零件裁出来放大，逐项数清孔列、槽/燕尾条、薄壁和边缘；高度色带只证明高度/有无悬空，不证明细节。若 `--layer 1` 之类首层图空白，不要直接判失败或放行：改用全层 flow 图 + `; FEATURE:` 的 Z 范围统计（首层应有 Bottom surface/Inner wall 的 Z≈首层高）交叉确认。支撑用 FEATURE E 统计兜底：没有 `Support` 特征或其 E≈0 才可说无支撑；若有 Support，必须同时读图看它是否落在孔槽/沟壑里。逐件顺序用 gcode 的 `; start printing object` id 顺序和 Z 复位确认：第一件达到最大 Z 后，第二件才从低 Z 开始，且两件 XY 范围分离。
- 切片后把输出 `Metadata/project_settings.config` 与参考逐项 diff：喷嘴、层高、墙数、填充、支撑类型/范围、温度、热床、耗材 id。系统同名预设会静默丢掉自定义值（如 2 墙变 4 墙、支撑被关掉），diff 不为零不开打。
- 摆件朝向：平的外表面贴床、型腔朝上。L 形板件用 `--orient 1 --arrange 1 --ensure-on-bed` 自动选最大平面贴床，再用 `bambu-studio --info` 和切片 footprint/高度核对朝向；别只信脚本。底壳原样；顶盖必须 `--rotate-x 180`。
- 多角度看刀路图：`uvx gcode-viewer /abs/plate_1.gcode -e /abs/out.png --camera <isometric|front|side|top> -r 1600x1600 --color-mode feature --no-bed`，另加首层/前几层视图；高度色带只能辅助，不能作为唯一证据。`gcode-viewer` 默认网格写死 250×210 mm，小件只占一小块；看不清时用 PIL 裁中心放大，或直接看 FEATURE 坐标统计，但视觉门禁仍需能看清细节。是否超 A1 256×256 热床以 `bambu-slice.py` 的 `result.json` 边界校验为准。
- 双色/多挤出头 3MF：`--load-filament-ids` 只对裸 STL/OBJ 生效，对 `.3mf` 无效。多体 `.3mf` 改包内 `Metadata/model_settings.config` 对应 `<part>` 的 `<metadata key="extruder" value="2"/>`（1-based AMS 槽位），再切。

## 打印机监控与发送

- 直接看 `scripts/bambu-send.py -h`。`scripts/bambu-send.py list` 列本地保存序列号与云端设备（只读，不打印）。配置里没有可用 IP 时明确提示需 `--ip`；本机 A1 直接用 192.168.11.237。
- 状态查询常刷 `Printer Values Not Available Yet`，开打后头一分钟可能整次 `mqtt did not connect`；先 `ping -c 2 -W 2 192.168.11.237` 唤醒再重试一次。状态值会滞后，`camera`（6000 端口）通常可用，与 MQTT 状态分开判断。
- 开打前 check list：
  1. 确认喷嘴口径与切片预设一致（0.6 喷嘴已确认是 hardened_steel 0.6）。
  2. 切片 AUDIT OK，无报错 WARN；若开了支撑显式传 `--allow-support`。
  3. 刀路视觉门禁已通过：已实际读过特征着色的多角度图和首层图，关键细节、孔槽、悬空面和支撑落点都看清且无支撑堵细节；核对 `Metadata/slice_info.config` / gcode 头部总耗材与支撑落点；超过 100 g 必须人工确认。
  4. 用 `scripts/bambu-send.py camera --ip <IP> /tmp/bed.jpg` 拍热床并实际读图，确认没有残件、支撑碎屑、异物后再 `upload`/`print`。等 `progress` 起来、床移到打印位再拍；画面黑且 `light=off` 时先开 LED（`turn_light_on()`）。
  5. 校准开关按用户要求传，例如三个校准全关：`--no-bed-leveling --no-flow-cali --no-vibration-cali`。

- 狂暴是打印时速度档，不是切片参数：开打后用 `print_speed` 命令设置（`bambulabs_api` 的 `set_print_speed_lvl(3)`；档位 0 静音/1 标准/2 运动/3 狂暴，传 4 会断言失败）。`get_print_speed()` 读回的是百分比 `spd_mag`，100 标准/124 运动/166 狂暴；读回值可能滞后，不因一瞬间没刷新就重复设置。开打后立刻设狂暴，不要靠改切片速度参数冒充。

- 排队任务（守着发车）：当前件正在打印、用户又排下一件时，不要等用户催、不要反复问。先把下一件按参考配置切片备好并审计通过；然后每 60 秒查一次 `status` 睡到当前件 `FINISH`。`FINISH` 后每分钟 `camera` 拍一张并实际看图判断；上一件被取走、床面干净的瞬间立刻 `print` 下一件。判定“被取走”以照片为准，不只看状态；还有残件就继续等下一分钟。打印机 RUNNING 时禁止提前发送。长等待切成 ≤9 分钟一段，段间重新查状态续上，不要一条命令守 40 分钟。

- 开打后值守监督：
  - 开打后主动询问用户是否需要守着打印。
  - 若需要守着，派一个后台子代理持续轮巡监督，提示词一句话：每 60 秒唤醒一次，执行 `status` 与 `camera` 拍图并实际检查画面；无异常则继续下一轮 60 秒休眠，直到 `FINISH`；一旦发现问题立即暂停并汇报。但同时不轻易停，瑕疵可接受，许多小问题实际上可以多打几层自己盖上去，确定过了很久情况也没有好转，或者情况继续恶化，立即暂停。仅主代理派发这一级子代理；被派者禁止再派任何子代理（包括因加载本 skill 而重复派发），自己直接轮巡到底。完工后 `FINISH` 把 LED 关掉（`turn_light_off()`）。

- SolidCraft 衔接：从大装配导出单件 STL 时，`inspect_design`/`export` 可能 `REQUEST_TIMEOUT`，尤其 GUI 忙时。先用 `running` 看应用是否空闲，等空闲再重试一次，别连发。导出后用 `bambu-studio --info` 核对尺寸、面数、manifold 和体积，再切片。

- 硬约束：A1 保持固件 `01.03.30.01` 不升级（防丢失未签名 LAN 命令）；严禁 logout 或删 `BambuNetworkEngine.conf`（会服务端吊销 token）；`camera` 需机屏开启 LAN Mode Liveview。

## SD 卡（FTPS）

云端只会显示云端绑定的机器，LAN 机器（如 A1）不在线也不影响走局域网。注意休眠唤醒：A1 待机休眠时 WiFi 省电可能丢弃首包，短超时单次扫 8883 或单次 `ping -c 1` 容易误判离线；先多发几个 ICMP ping（如 `ping -c 3 -W 2 192.168.11.237` 或全网段 ping 唤醒）再扫 8883（超时 `>= 1.5 s` 或重试 2 次）：

```bash
python3 -c 'import socket,concurrent.futures as c
def p(i):
    for _ in range(2):
        try: socket.create_connection((f"192.168.11.{i}",8883),1.5); return i
        except Exception: pass
print([r for r in c.ThreadPoolExecutor(128).map(p,range(1,255)) if r])'
```

取 access code 后用 curl 走隐式 FTPS（ftplib 的隐式 TLS 处理麻烦，curl 一行搞定）：

```bash
IP=192.168.11.237
CODE=$(jq -r '.access_code[]' ~/.var/app/com.bambulab.BambuStudio/config/BambuStudio/BambuStudio.conf | head -1)
curl -sk --ftp-ssl --list-only "ftps://bblp:$CODE@$IP/"          # 列目录
curl -sk --ftp-ssl -o out.avi "ftps://bblp:$CODE@$IP/ipcam/<file>" # 下载
```

- 目录：`/` 是历史任务 `*.gcode.3mf`；`/ipcam/ipcam-record.YYYY-MM-DD_HH-MM-SS.N.avi` 是机内摄像头分片录像（MJPEG 1536x1080 5fps，一片约 9 min / 135 MB，按时间排序，只保留最近几天）；`/timelapse` 通常为空（要机屏开 timelapse）；`/recorder/*.bin` 是加密的 AI 检测快照，读不了；`/logger/*.log` 可读。
- 没有断点续传：服务端只接受 `REST 0`，`--range 100-` 会 `curl: (31) Could not use REST`。`--range 0-1258000` 能取头部片段，这是低成本抽帧定位失败时刻的办法。断开只能整片重拉。
- 慢且不可并发加速：实测 ~240 KB/s，多连接不叠加（瓶颈在机器 SD/WiFi），一片 9 min 的录像要拉 ~9 min。下载放 tmux 里跑，别占用工具超时。
- 复盘流程：`bambu-send.py status --ip $IP` 看 state/剩余；`camera --ip $IP x.jpg` 看现状；列 `/ipcam/` 最新的几片，各取 1.2 MB 头部 `ffmpeg -ss 1 -i head.avi -frames:v 1 -y y.jpg` 抽帧对比，定位开始散丝的分片；确认后再整片下载、`ffmpeg -f concat` 合成 mp4。
