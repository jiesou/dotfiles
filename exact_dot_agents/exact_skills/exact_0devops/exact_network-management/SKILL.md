---
name: network-management
description: Network topology, SSH access, routing, OpenClash config operations.
disable-model-invocation: true
---

# 网络管理

## 操作原则

- **长程 SSH 任务全都用 tmux 执行**（每个 ssh 连接必须独立长连接）。
- 不要直接用 shell tool 在宿主机操作。

## 大网段

| 代号 | 出口路由器 | ISP | 带宽 | 备注 |
|------|-----------|-----|------|------|
| wy100 | 192.168.100.1 | 联通 | 300M | 学校,WY信息中心私拉 ImmortalWrt，直连 PPPoE |
| inno11 | 192.168.11.1 | 电信 | 50M, 上行 10M | 学校,创新实验室私拉 ImmortalWrt，没改桥接，光猫拨号 |
| wsc13 | 192.168.13.1 | 移动 | 1000M | WSC家 pveImmortalWrt，直连 PPPoE |
| edu1055 | 10.55.x.x | 校园网（电信） | 外网垃圾内网千兆 | 终端接入均需认证 |

_以上网段，各自分布在独立的物理地域点，不直接互通_

## 完整拓扑总览

```
Internet
    │
    ├── 联通 300M(学校,WY信息中心) — [PPPoE] 192.168.100.1 i5 小主机 (ImmortalWrt)
    │   └── SSH 端口 23333
    │        │
    │        └── 192.168.100.100 — J1900 (eduGatewayImmortalWrt)
    │            EasyTier: 10.144.100.100/24
    │            10.55.2.118 ←→ 校园大内网 10.55.2.1 (不可控)
    │                    │
    │            10.55.225.235 — hp-server (Ubuntu Server)
    │            192.168.11.131
    │                    │
    │                    │
    │                    │
    ├── 电信 50M(学校,实验室) — [没改桥接] 192.168.11.1 — NanoPi R2S 路由器 (ImmortalWrt)
    │                    │
    │                    ├── 192.168.11.192 — chenPC (Fedora Bluefin)
    │                    │   └── DHCP 模式 → 默认走 11.1 (电信)
    │                    │   └── GRE 模式 → 切 hp-server 网关走 100.1 (联通)
    │                    └── EasyTier: 10.144.11.1/24
    │                         │
    │                    ─ ─ ─ ─ ─ ─ ─ ─ ─  (EasyTier 子网 VPN)
    │                         │
    ├── 移动 1000M(WSC家) — [PPPoE] 外部公网拨号路由器 (pveImmortalWrt) 
    │   192.168.13.1 (LAN / br-lan)
    │   EasyTier: 10.144.13.1/24
    │        │
    │        └── 192.168.13.101 — PVE Ubuntu LXC / CasaOS
    │             Docker 网络 172.18.0.0/16
    │               └── Hermes 容器 172.18.0.2
    │             Docker 网络 172.17.0.0/16
    │               ├── aria2
    │               ├── openlist
    │               ├── rustdesk-server
    │               └── ...
    │
    ├──── (13.x ←→ 11.x 通过 EasyTier 覆盖网络 — 10.144.x.x/24，跨越物理位置)
    ├──── (13.x 的 ET 流量可经 eduGateway 中继；13 LAN 与 100 LAN 之间没有直连路由，wy100 查 13 网段走 PPPoE)
    ├──── (另有 FangHome_R2S 10.144.6.1/24、FangHome_Lizhai 10.144.8.1/16 两个家庭点，同一 EasyTier 网内)
    └──── (192.168.11.131/10.55.225.235 ←→ 10.55.2.118，跨越物理位置)
```

## 网段细节

### 192.168.1.0/24 — 学校,实验室,电信50M光猫下游

> 此处描述的 .1 网段仅指 **实验室电信50M光猫下游**，每个光猫下游都有各自 .1 网段，但不同光猫的 **.1 **肯定不通**

| 设备 | IP | 角色 |
| -------------- | -------- | -------- |
| 电信光猫 | 192.168.1.1 | 光猫拨号，提供 WAN 出口和 DHCP |
| QKJ 白色方盒子硬路由  | 未核实 | QKJ TL-RAC1950G 易展版，普通硬路由 |
| QKJ 飞牛台式机 | 192.168.1.5 | QKJ 飞牛 NAS |
| NanoPi R2S (主路由) | 192.168.1.2（DHCP） | ImmortalWrt WAN 侧，NAT 到 192.168.11.0/24；地址以现网实查为准 |
| wy TPLINK 硬路由 | 192.168.1.8 | 硬路由，NAT 到 192.168.2.0/24 |

- 电信光猫假超管页面：http://192.168.1.1:8080/start.ghtml，用普通账号登录即可有部分超管功能。
- QKJ 白色方盒子硬路由 提供 WiFi：
  - 提供 `CMCC-SDyb`（2.4G）和 `CMCC-SprF`（5G）WiFi

### 192.168.11.0/24 — 学校,实验室

| 设备 | IP | 角色 |
| -------------- | -------------- | ---------------------------------------------- |
| NanoPi R2S 路由器 | 192.168.11.1 | ImmortalWrt, DHCP 服务器, OpenClash fake-IP, EasyTier 10.144.11.1/24 |
| chenpc.lan | 192.168.11.192 | Fedora Bluefin Linux 桌面 |
| hp-server.lan | 192.168.11.131 | Ubuntu Server (双网卡: 同时有 10.55.225.235) |
| 360T5G-BCA2.lan | 192.168.11.118 | 360 T5G 硬路由 |
| R7000-E772.lan | 192.168.11.243 | Netgear 网件 R7000 路由器，Merlin |
| BatteryAngle-81a518.lan | 192.168.11.120 | 贴片机厂房排风扇的智能插座 |

- 此网段网络设施的 IP 基本都通过 R2S 的 DHCP Server 设置了静态

#### IPv6 相关改动（2026-09-17）

由于电信网断了，需要走WY联通的IPv6，进行调整：

- `dhcp.lan.ra_default='1'`：LAN 口 RA 带默认网关标志，电脑才有 v6 默认路由。删掉验证过一次：纯 v6 站全断（`test6.ustc` 报网络不可达），证明必须留。改完只重启 odhcpd，不碰 OpenClash。
- `openclash.config.china_ip6_route` 1→0：国内 v6 也进代理走联通。

#### 学校,实验室 内的网络设施细节

##### 网是怎么连的？

- NanoPi R2S 作为主路由，提供光猫下 192.168.1.2（DHCP 获取）到 192.168.11.0 的 NAT
- 360T5G-BCA2.lan 仅提供 WiFi：设置为 AP 模式，不额外带 NAT
  - 提供 `TP-LINK-AC1900` 和 `TP-LINK-AC1900-5G` WiFi
    - WiFi SSID 叫作“TP-LINK”是 **历史遗留** ，设备实际上就是 360 硬路由
  - 两路 LAN
    - 一路给 网件R7000 提供给学生用
    - 一路走到楼上再走下来，给锐捷 YS110G 交换机 提供给老师用
- R7000-E772.lan 仅作为交换机使用：设置为 AP 模式，不额外带 NAT，同时还把 WiFi 无线 功能关掉了
  - 没有多的千兆交换机了，“AC1900”级别的路由器却有很多，于是将路由器关掉无线，当作纯交换机了，还附带 Merlin 丰富的网管功能
  - R7000-E772.lan 下游主线分两路
    - 一路直接提供给 实验室里面 几台电脑
    - 一路通过长长的白色网线走出来 连接到 D-Link 友讯 DES-1024R+ 24 口的百兆 大交换机上
      - 提供给 实验室外面 两台电脑
      - 也迂回去，提供给 实验室里面 的几台电脑（提供更多网口）
      - hp-server 物理上也是连接在这里的

> 友讯交换机标称百兆；hp-server 的 enp1s0、enp2s0 当前协商均为 1000Mbps，上游各跳的实际速率未核实。

##### 关于其他线路

- 黑色大的 wy TPLINK 硬路由 (192.168.1.8) 和 NanoPi R2S (192.168.1.2，DHCP) 是兄弟设备
- 192.168.1.8 作为路由和 WiFi，下游网段 2.x，提供光猫下 192.168.1.8 到 192.168.2.0 的 NAT
  - 提供 `TP-LINK_wy` 和 `TP-LINK-5` WiFi
  - `TP-LINK_wy` 和 `TP-LINK-5` SSID 看上去是两个不相干的网络，实际上就是同一个网络的 2.4G 和 5G，是 **历史遗留**

实验室 WAN 默认走电信 50M
在 NanoPi R2S 坏的情况下：
  - 替代路径（电信 50M）: → `TP-LINK_wy` WiFi → 电信 50M

在电信 50M 坏的情况下：
  - chenPC 专用：切到 `WY UNICOM GRE 隧道` 配置 → hp-server (wygre) → eduGateway → 100.1 (联通 300M)
  - 其他终端把默认网关指向 hp 不会走 GRE（hp 的规则 100 只匹配源 192.168.11.192，其余回 11.1）
  - 替代路径（校园网，仅 hp 本机）: → hp-server(11.131) → 校园网物理口

##### 关于贴片机厂房排风扇的智能插座

开放接口可以开关，通过：
```
curl 'http://192.168.11.120/api/set_relay_switch' -H 'Content-Type: application/json' --data-raw '{"relay_switch":true}'
```
true 即开启， false 即断电

- NanoPi R2S 上通过 cron 实现了排风扇的定时开关，详阅 http://192.168.11.1/cgi-bin/luci/admin/system/crontab
- 也提供一个网页面板，直接访问 http://192.168.11.120 即可
  - 贴片机厂房内 WiFi 信号很差，网页很慢，可能需要耐心等待一分钟以上！晚上不行就早上试！
  - 直接使用 curl 调用 http 接口更轻更快
- 它会提供一个 mDNS，可以 ArduinoOTA（小心不要 OTA 坏了）
- 硬件是修改了 https://oshwhub.com/oldfox126/xin-guo-biao-wu-kong-ji-liang-cha-zuo-10a

---

### 192.168.13.0/24 — WSC家

| 设备 | IP | 角色 |
| -------------- | -------------- | ------------------------------------------------------- |
| pveImmortalWrt | 192.168.13.1 | ImmortalWrt, PPPoE 出口, DHCP 服务器, OpenClash fake-IP, EasyTier 10.144.13.1/24 |
| PVE LXC 容器 | 192.168.13.101 | CasaOS + Docker |

#### DDNS 与外部访问

WSC 家控制两个域名（NS：`loliis.top` 在 Cloudflare，`jiecs.top` 在阿里云云解析 DNS 带备案）：

| 域名 | 用途 |
| ---- | ---- |
| `loliis.top` | `i.loliis.top` 是 WSC 家（13.1 移动 1000M PPPoE）的 **IPv6 DDNS**，解析到 13.1 的公网 IPv6 |
| `jiecs.top` | `*.jiecs.top` 接入 **腾讯云 EdgeOne 免费 CDN**，可设置自定义回源端口，对外提供公网 80/443 双栈 |

三个关键路径：

| 路径 | 是什么 |
| ---- | ------ |
| `i.loliis.top:23333` | 13.1 的 SSH（dropbear 只听 22，防火墙 IPv6 DNAT `23333 → 22`） |
| `i.jiecs.top` | **trojan + ws** 回家节点（13.1 OpenClash `trojan-in`） |
| `i-et.jiecs.top` | **EasyTier WebSocket 中继**（`ws://`，走 80，无证书；背后经 EdgeOne 源站组分流至 GCP、ByteVirt、家里三个目标） |

- DDNS：13.1 上 ddns-scripts 跑 Cloudflare 更新
- `i.loliis.top` 的 Let's Encrypt ECC 证书由 acme.sh 签发（`/etc/acme/i.loliis.top_ecc`）
- 两台 VPS EasyTier 节点：`10.144.255.1/16` 为 ByteVirt HK（hostname `ByteVirt_HK_ET`，IPv4 DDNS `bytevirt-hk-512-kvm-lite.qqo.pp.ua`），`10.144.255.2/16` 为 GCP us-central1（hostname `GCP_us-central1_ET`，DDNS `gcp-us-central1.qqo.pp.ua`）。两台 VPS 的 systemd 服务互相加入对方 DDNS peer，替换原来的裸 IP peer
- 11.1、13.1、eduGateway 的 easytier `peeradd` 统一为：`ws://i-et.jiecs.top` + `tcp://i.loliis.top:11010` + `udp://110.42.103.37:11010` + `tcp://gcp-us-central1.qqo.pp.ua:11010` + `tcp://bytevirt-hk-512-kvm-lite.qqo.pp.ua:11010`
- 阿里云 DNS（`jiecs.top`）改解析走 `~/.agents/skills/0connect/alidns/scripts/alidns.mjs`（该 skill 默认禁用模型调用，直读其 `SKILL.md` 即可）
- 13.1 另有 `ss-in` 也是回家节点

---

### 10.55.0.0/16 — 校园大内网

| 设备 | IP | 角色 |
|--------|-----|------|
| 校园大内网路由 | 10.55.2.1 | 不可控的上游路由器 |
| hp-server | 10.55.225.235 | 从 11.x LAN 双网卡接入 |
| eduGateway | 10.55.2.118 | ImmortalWrt，三层转发 eth0（校园网）↔ eth1（192.168.100.x），不是桥接 |
| 信息中心应用服务器 | 10.55.2.95 | Ubuntu，80,61,71 等端口可直接访问 |

- 校园网内很少使用 DHCP（出于安全管理原因），直连 10.55 的设备都需要静态 IP 配置

#### hp-server 校园网自动认证

校园网使用 captive portal 认证（`ac_portal/login.php`，RC4 加密）。学校每天在固定时间点登出所有设备，因此需自动重认证
eduGatewayImmortalWrt 在WY信息中心机房，配置了服务器免认证
hp-server 作为实验室里接入校园网的设备，所以需要认证

systemd 服务：
```bash
ssh ubuntu@192.168.11.131 'systemctl status custom-edu-auto-auth.service'
ssh ubuntu@192.168.11.131 'systemctl status custom-edu-auto-auth.timer'
ssh ubuntu@192.168.11.131 'sudo systemctl start custom-edu-auto-auth.service'
ssh ubuntu@192.168.11.131 'systemctl status custom-edu-watch.service'  # 断网监控：每30s检测，连续3次断连写journal
```

认证脚本： `/home/ubuntu/Dev/EduAutoAuth/edu_auth.py`
校园网账号： 用户名 `fangke`，密码硬编码在脚本中
portal 地址 `10.55.224.217`，绑定网卡 `enp2s0`

**认证失败排查：**
1. 检查 ARP：`ip neigh show dev enp2s0` —— `10.55.225.1` 应为 `REACHABLE`
2. 如为 `INCOMPLETE`，说明校园网认证没过，或交换机端口做了限制（MAC 过滤 / VLAN 变动 / 802.1X）
3. 尝试 enp2s0 down/up 重连
4. 手动触发认证：`sudo systemctl start custom-edu-auto-auth.service`

#### hp-server nft/gost 端口转发

hp-server 上有 nftables 规则持久化：
- 规则文件：`/home/ubuntu/Dev/gost-inout-proxy/wyunicom-edu-gateway-forward.nft`
- systemd 服务：`nftables-rdp-forward.service`
  - 启动/重载会自动 flush 旧规则并从 `.nft` 文件重新加载
  - 同时维护 Docker DOCKER-USER chain 的对应 ACCEPT 规则

```bash
ssh ubuntu@192.168.11.131 'sudo systemctl restart nftables-rdp-forward.service'
```

#### 10.55.2.95 — 信息中心应用服务器

一台 Ubuntu 服务器承载了学校很多数字化服务

| 端口 | 服务名称 | 框架 | 说明 |
|------|---------|------|---------|
| 22 | SSH | OpenSSH 8.9p1 | Ubuntu 系统管理 |
| 51 | 软件下载中心 | gunicorn/Flask | 校内软件分发（钉钉/微信/WPS） |
| 61 | 通勤管理系统前端 | nginx → Vite SPA | 学生通勤/门禁管理 |
| 71 | 深信服 AC 面板 | gunicorn/Flask | 在线用户查看 + 定时批量注销 |
| 80 | 应用导航门户 | nginx | 汇总页，加载 config.json 列全部内网应用 |
| 82 | 双余额消费查询 | gunicorn/Flask | 输学号查食堂消费记录 |
| 86 | 学生请假查询 | gunicorn/Flask | 返回 500（可能数据库断连） |
| 100 | 成绩查询前端 | nginx → React SPA | Ant Design，全校成绩查询 |
| 888 | nginx 默认页 | nginx | 空站点配置 |
| 1000 | 成绩查询 API | gunicorn/Flask | 自明/鹏达成绩系统后端，SQL Server via ODBC 17 |
| 3000 | 标签管理前端 | nginx → React 19 | Vite import maps (esm.sh) |
| 3010 | 青瓷教学平台前端 | nginx → Vue 3 SPA | 千峰翠色·青瓷资源展示 |
| 3306 | MySQL 8.0.35 | — | 端口暴露，但密码非弱口令 |
| 5000 | exam-system | gunicorn/Flask + JWT | 在线考试系统，独立数据库 |
| 5001 | 标签系统 API | Express/Node.js + SQLite | 学生行为记录标签系统 |
| 5050 | 通勤系统 API | Werkzeug/Python + JWT | 通勤管理后端 |
| 8000 | 晚自习统计 | FastAPI/uvicorn | 晚自习考勤、批次、排班 |
| 8086 | 在线练习平台前端 | nginx → React SPA | 网络技术基础题库（Ant Design） |
| 8989 | Edge TTS | Python HTTP | 文字转语音（不可用） |

_以上信息截止 2026.06.06_

#### 192.168.8.0/24 — 校园网服务器网段

| 设备 | IP | 角色 |
|------|-----|------|
| S7706 核心交换机 | 192.168.8.1 | 8.0/24 网关，web 管理 443（301 → `/simple/view/login.html`） |
| 群晖 NAS | 192.168.8.244 | DSM，80/443/5000/5001/23/139/445 |

校园核心自己就在路由这个网段，全网只需补 `192.168.8.0/24` 路由，写法与 10.55 网段一致。

```
hp-server(10.55.225.235) → 10.55.225.1 → 1.1.1.2(S7706) → 192.168.8.244   # 本机物理口，0.35ms
chenPC → hp → GRE → eduGateway → 10.55.2.1 → ...（NAT_TO_SRV）
其他 11/13 终端 → EasyTier → eduGateway → 10.55.2.1 → ...（NAT_TO_SRV）
100.x → wy100 → eduGateway（静态直达）→ 10.55.2.1 → ...（NAT_TO_SRV）
```

| 设备 | 配置 |
|------|------|
| eduGateway | `network.route_srv`：`192.168.8.0/24 via 10.55.2.1`；`firewall.nat_srv`：lan → eth0 对该网段 MASQUERADE；`easytier.@easytier[0].proxy_network` 加 `192.168.8.0/24` |
| hp-server | netplan `60-enp2s0-static.yaml` 主表加 `192.168.8.0/24 via 10.55.225.1`（本机直连校园网，无需 NAT） |
| 100.1 | `network.@route[3]`：`192.168.8.0/24 via 192.168.100.100` |
| 11.1 / 13.1 | 无配置，EasyTier 广播后自动学到 `192.168.8.0/24 dev tun0` |

配置约束：

- 校园核心没有到 `192.168.11.x` / `10.144.x` 的回程路由，经 eduGateway 出校园必须 MASQUERADE：`NAT_TO_EDU` 只匹配目的 `10.55.0.0/16`，`NAT_TO_SRV` 只匹配目的 `192.168.8.0/24`，都在 eth0 出口。eduGateway 的 ET 区与 wan(eth1) 区 masq 已关，站间转发不做 SNAT
- eduGateway 虽宣告 `10.55.0.0/16`，主表没有覆盖整段的校园汇总路由，只有具体网段（2、225、226、229 等）经 eth0；查某个校园地址实际落点以 `ip route get` 为准，不能按宣告范围推断整段可达
- fw4 的 `config nat` 中 `dest_ip` 只接受单值，写成列表会被整条跳过（`option 'dest_ip' must not be a list`）。覆盖多个网段要各开一个 section
- hp-server 的 `ip rule 100: from 192.168.11.192 lookup 100`（仅 chenPC 源走 GRE）；chenPC 访问校园网段经 GRE 到 eduGateway：`10.55/16` 走 `NAT_TO_EDU`、`8/24` 走 `NAT_TO_SRV`，不走 hp 物理口直达（hp 本机走主表物理口）

---

### 192.168.100.0/24 — 学校,WY信息中心 外部路由器网段

| 设备 | IP | 角色 |
| ---------- | --------------- | ------------------------------------------------------- |
| 外部公网拨号路由器 | 192.168.100.1 | ImmortalWrt, PPPoE 出口, DHCP 服务器, OpenClash fake-IP |
| eduGateway | 192.168.100.100 | ImmortalWrt，外部路由器前的终端节点，EasyTier 10.144.100.100/24；eth1 当前只有 ULA（`fd71:431d:5f6c::/64`）与链路本地地址，没有全球单播 IPv6 |

#### eduGateway 防非法 RA（2026-09-17）

有坏设备在乱发 IPv6 路由广播（RA），会把 edu 的默认路由带跑偏。做法：eth1 只认 100.1 主路由（MAC `00:e0:4c:16:24:f7`）的 RA，坏 MAC（`d2:11:e5:9e:f2:64`）的包全丢，外加 `network.wan6.accept_ra='2'`（只收本站点 RA）

- 防护脚本 `/etc/firewall.raguard.sh`（firewall include 自动重建，幂等），看计数：`ssh root@192.168.100.100 'nft list chain netdev ra_guard ingress'`

---

## 关键路径

### 13.x → 11.192：EasyTier LPM + GRE（绕过 50M 电信）

100.100 通过 EasyTier 宣告 `192.168.11.192/32`（LPM 优先于 11.1 的 `/24`），13.1 自动将 11.192 流量发往 100.100：

```
13.1 → EasyTier P2P → 100.100 → GRE (gre4-innogre, 172.16.69.0/30) → hp-server → 11.192
```

回程：

```
11.192 → 11.131 (chenPC 站点前缀统一 via 11.131，见下方 NetworkManager 配置) → GRE → 100.100 → EasyTier → 13.1
```

eduGateway 的 `.192/32 via GRE` 持久路由在 UCI 里写 `target '192.168.11.192'` + `netmask '255.255.255.255'`，现场用此写法，network reload 后该路由在位。GRE 只承载 chenPC：到 11 网段其他设备走 EasyTier，11.1、hp 本机都不经 GRE 回程。

eduGateway 只宣告 `.192/32`，不宣告 `.131/32`；ET、WAN 两区 `masq=0`；11.1 没有 GRE `/30` 回程；hp 主表没有 `10/8 via GRE`，表 100 只由 `.192` 源选中；GRE 不参与 ET 节点间底层连接。校园 eth0 与宿舍的独立业务 NAT 保留。

注意：同 LAN 的 ET 终端也可能学到这条 `/32` 并优先选 tun0（最长前缀优先于本地 `/24`），实际是否受影响以该终端查表为准；11.1 本机访问 chenPC 走 br-lan。

### 100.x ↔ 11.x 路由

11.x → 100.x：普通 11 设备经 11.1 的 EasyTier 到 eduGateway 再从 eth1 入 100 LAN，chenPC 经 hp→GRE→eduGateway；回复按真实来源在 wy100 查表（源在 11/24 走 `via 192.168.100.100`，源为 10.144 虚拟地址才走 `10.144.0.0/16 via 100.100`）。100.1 上有一条持久路由（`uci`）：

| 设备 | 路由 | 用途 |
|------|---------|------|
| 100.1 | `192.168.11.0/24 via 192.168.100.100` | 100.x 访问 11 网段的入口 |

```
100.x → 100.1 → 100.100 → GRE (gre4-innogre, 172.16.69.0/30) → hp-server → 11.192（仅 chenPC，走 edu 的 .192/32）
100.x 其他站点 → 100.1 → 100.100 → EasyTier → 11.1 → 11.x
```

回程原先就有

### chenPC 互联网出口

| 模式 | 路径 |
|------|------|
| DHCP (默认) | 11.192 → 11.1 → 电信 50M |
| GRE 隧道 | 11.192 → hp-server (wygre) → eduGateway eth1 → 100.1 → 联通 300M |

## chenPC NetworkManager 配置

chenPC 上有三个有线配置文件，均绑定 enp9s0：

| 配置名 | 方法 | IP | 网关 | DNS | 出口 |
|--------|------|------|-----|------|-----|
| 有线连接 DHCP | DHCP (auto) | DHCP 分配 | 192.168.11.1 (11.1) | 11.1 分配 | 电信 50M |
| WY UNICOM GRE 隧道 | Manual | 192.168.11.192/24 | 192.168.11.131 (hp-server) | 192.168.100.1 | 联通 300M |
| 校园网 DIRECT | Manual | 10.55.225.235/24 | 10.55.225.1 | 223.5.5.5 | 校园内网直连，无物理连接，仅在需要时调试使用 |

注：GRE 隧道配置的 IPv6 为 disabled；校园网 DIRECT 与 hp 同用 `10.55.225.235`，同一网段同时启用有地址冲突风险。

### DHCP 模式静态路由

一组静态路由（`nmcli con show "有线连接 DHCP"` 的 `ipv4.routes`），都是**基础设施路由**——与 edu 的 `/32` 正向配对，不管 chenPC 用哪个出口都必需：

| 路由 | 下一跳 | 用途 | 性质 |
|------|-------|------|------|
| `172.16.69.0/30` | `192.168.11.131` (hp-server) | 到 GRE 对端地址（172.16.69.1）的路由，管理/诊断用；不产生隧道保活流量 | 双向可达 |
| 站点前缀清单经 hp | `192.168.11.131` (hp-server) | `10.144.0.0/16`、`192.168.100.0/24`、`192.168.13.0/24`、`192.168.0.0/24`、`192.168.6.0/24`、`192.168.7.0/24`、`192.168.8.0/24`、`10.55.0.0/16`：远端经 edu `/32`+GRE 进来的连接，回程必须原路经 hp→GRE→edu 返回；回程与正向不对称时可能被状态防火墙丢弃或被改源 RST | 回程配对 |

**设计意图：**
- 站点路由只放在 DHCP 配置：GRE 模式默认出口就是 hp，重复路由没有意义（已删原 GRE 配置里 `192.168.13.0/24 via 11.1` 一条）；DHCP 模式靠这组路由保证回程与正向同路。
- 核心目的：远端流量经 edu `/32` → GRE → hp 到达 chenPC 后，chenPC 对这些目的前缀的回复必须经 hp 原路返回，保证 edu 两向都走 GRE 对齐；不对称时可能被状态防火墙丢弃或被改源 RST，须以双向查表和真实源核查为准，不能只凭单条计数下结论。
- `192.168.100.0/24` 同理经 hp：100.x 主动连接进来后，PC 的回复经 hp→GRE→edu eth1 返回，edu 两向都在 GRE/eth1 上对齐；这也是无 NAT 时 100→PC 仍可达的前提。
- GRE 模式 DNS 继续用 `192.168.100.1`：经 hp→GRE→edu eth1 直达 wy100，不依赖 EasyTier。

## 管理密码/密钥

SSH 均可直接通过密钥接入以下设备：

| 设备                     | 地址                      | 端口    | 密码             | 系统             |
| ----------------------- | ----------------------- | ----- | -------------- | -------------- |
| NanoPi R2S              | `root@192.168.11.1`     | 22    | `vM4*2kQY`       | ImmortalWrt    |
| hp-server               | `ubuntu@192.168.11.131` | 22    | sudo 密码 12345678 | Ubuntu Server  |
| chenPC                  | `chen@chenpc.lan`       | 22    | -              | Fedora/Bluefin |
| eduGateway              | `root@192.168.100.100`  | 22    | `12345678`       | ImmortalWrt    |
| WY信息中心 外部路由器      | `root@192.168.100.1`    | 23333 | `12345678`       | ImmortalWrt    |
| pveImmortalWrt          | `root@192.168.13.1`     | 22    | -              | ImmortalWrt    |
| PVE Ubuntu LXC / CasaOS | `root@192.168.13.101`   | 22    | -              | Ubuntu Server  |

统一使用 `servers_id_jiesou_ed25519` 密钥，使用 `ssh-copy-id` 拷贝到所有服务器上
一般均使用 SSH 密钥认证，不需要密码。

其他各种密码：

| 设备 | 密码 |
| ----- | ---- |
| 电信光猫 (192.168.1.1) | 用户 useradmin 密码 Lenovo2366 |
| 360T5G-BCA2.lan (192.168.11.118) | 用户 admin 密码 12345678 |
| R7000-E772.lan (192.168.11.243) | 用户 admin/root 密码 12345678 |
| WiFi: TP-LINK-AC1900 | `2QiA74UZ` |
| WiFi: TP-LINK-AC1900-5G | `2QiA74UZ` |
| 黑色大的 wy TPLINK 硬路由 (192.168.2.1) | 管理密码 Lenovo2366 |
| WiFi: TP-LINK_wy | `Innovation` |
| WiFi: TP-LINK_5 | `Lenovo2366` |
| QKJ 白色方盒子硬路由 (192.168.1.2) | 用户 admin 密码 uAw6WZ5D |
| WiFi: CMCC-SDyb | `2QiA74UZ` |
| WiFi: CMCC-SprF | `2QiA74UZ` |

### Oxylabs ISP 落地（美国 Comcast AS7922）

ByteVirt HK 上跑的独立 sing-box 实例，把流量从美国 ISP IP 出去：

| 项 | 值 |
| --- | --- |
| 账号 | dashboard.oxylabs.io，Google `jiechushou@gmail.com` 直接登录（有 $5 欢迎额度） |
| 实例 | `vps-isp-us`，Dedicated ISP Proxies $3.3/IP/月，出口 `48.47.189.234`（AS7922 Comcast） |
| 上游 | `disp.oxylabs.io:8001`，`user-disp_fc468c51` / `ZZkxlOV_ts7b`；VPS IP 已白名单 |
| VPS 入口 | `23.175.201.177:38521`(socks5) / `:38522`(http)，用户 `oxy` 密码 `b96b1cMWIiyWe7` |
| 服务 | `sing-box-oxylabs.service` + `/etc/sing-box/oxylabs-isp.json`（不影响原 config.json） |

```bash
curl -x http://oxy:b96b1cMWIiyWe7@23.175.201.177:38522 https://ip.oxylabs.io/location
```

## OpenClash 配置

**重要：** 绝大多数 (99%) 问题和 openclash/mihomo **无关** ，不要绕弯路去研究 openclash。不要自以为是！

> 如果真的涉及 OpenClash 问题，务必先调用 openclash-troubleshoot SKILL

### 配置文件操作约定

同步/修改 OpenClash 配置时，始终编辑当前活跃的配置文件：

| 路由器 | 活跃配置 |
|--------|--------------|
| 192.168.11.1 | `/etc/openclash/config/wscmixed.yaml` |
| 192.168.13.1 | `/etc/openclash/config/config.yaml` |
| 192.168.100.1 | `/etc/openclash/config/wscmixed.yaml` |

**重要：** 各路由器的 OpenClash 设置独立 — DNS 配置尤其不同。不要盲目复制配置，要先检查差异，只应用 diff。

> 涉及配置文件操作，务必先调用 openclash-multi-host SKILL

#### 详细配置注意事项

- 所有路由器都运行 OpenClash fake-IP 模式+nftables TProxy 透明代理。
- 通过 clash 内核内的 SRC-IP-CIDR 规则分流，以及 OpenClash 基于 nftables 的“来源流量访问控制”功能，实现部分设备走科学，部分设备不走科学。
- OpenClash 通常都设置了 定时重启，每天早上 6:00。
- OpenClash 主要只用一个 .yaml 配置，将各种机场、自建节点混到一个配置文件里使用，也方便设置自己的规则和 DNS。

### 实时操作约定

**更换节点** 、 **切换规则** 等操作，应该通过 Clash API， 而不是 编辑配置文件

你可以用 curl 操控 Clash API，
位于：
- `http://192.168.11.1:9999`
- `http://192.168.100.1:9999`

#### 实时操作规则

- 操作前，先分析当前 `Default` 出站的流量走向！
- 分析流量走向需要依据并结合实际 rules，而不是根据语义盲猜
- 先获取延迟、healthcheck 再考虑换节点
- `Premium` 和 `PremiumDomesticSites` 出站是实验室内的白名单电脑专用。基于 `premiumip` 规则，进行白名单 IP 筛选。检查方式：

```
ssh root@192.168.11.1 'cat /etc/openclash/config/wscmixed.yaml' | grep -B 1 -A 10 'premiumip:'
```

#### 关于 "OpenCodeFree" proxy group

2026-08-15: OpenCode Zen 上提供的免费模型（如 Big Pickle、DeepSeek V4 Flash）有用量限制，每 5 小时和 12 小时都会刷新，有多级免费用量限制。但它实际上是只基于 IP 来进行限制的，而不依赖任何账号/密钥验证。

因此，通过 OpenCodeFree 的 proxy group，允许将 opencode.ai 域名单独路由到这个 group 下。这样，如果免费配额用完了，就针对 opencode.ai 换一个节点换一个 IP 即可享受新额度。

提示：在 OpenCode Agent 外，也可直接使用 OpenCodeFree，只需要将 API key 固定设为 "public"，添加 OpenCode User-Agent 等手段绕过即可。除此之外，默认情况下 DeepSeek V4 Flash Free 的上下文被限制在 200+K，但实际上只在前端做了限制，可以直接覆盖配置文件来启用 1M（100 万）上下文。

_未来 OpenCode 免费配额的使用可能会发生变化，这里仅记录一下_

## 断网故障排除直接流程（无论什么问题，严格遵守）

1. 实验室内完全连不上网，检查电信光猫是否“光信号闪红灯”，如果是，则是运营商的问题，打师傅电话修光纤了
 - 修光纤的期间，可以见 #关于其他线路 章节，切换其他线路
2. 如果不是运营商的问题，尝试重启对应网络接口（ifdown+ifup）。还是不行，那重启整个 NanoPi R2S（直接拔电插电）能解决 99% 的问题
3. 如果 R2S 不可恢复，用 `TP-LINK_wy` 和 `TP-LINK-5` WiFi 即可，见 #关于其他线路 章节
4. 如果 运营商问题 和 R2S故障 叠加：只有 chenPC 可切到 `WY UNICOM GRE 隧道` 配置经 hp 的 GRE 逃生出口（hp 规则 100 只匹配源 192.168.11.192）；其他终端把默认网关指向 hp 也会回 11.1，不走 GRE，见 #关于其他线路 章节
5. **重要：** 绝大多数问题和 openclash/mihomo **无关** ，不要绕弯路去研究 openclash
6. 只有 overlay 内网不通、外网正常：`ip addr show tun0` 少了 `10.144.x.x/8`（只剩 `/24`），是 `easytier restart` 时 netifd 约 1/3 概率漏加地址。**`network reload` 修不了**（netifd 状态是假的，`ubus call network.interface.EasyTier status` 仍报 `"up": true` + `/8`），要 `ifup EasyTier`。开机/重启机器不踩这个坑，`/8` 一直在
7. 只有 IPv6 打不开：多半是 PD 前缀过期 —— `ip -6 addr` 里地址带 `deprecated`、`preferred_lft 0sec`，而 `ubus` 里 wan6 仍报 up、路由也还在，容易漏判。`ifup wan6` 十几秒换到新前缀即可，主要取决于上游运营商。
8. 只有 chenPC 跨站不通、本机 LAN 和其他 11 设备正常：查三件事是否对齐——edu 是否宣告 `.192/32`、edu 到 `.192` 是否走 GRE、PC 站点前缀是否经 hp 配对。不对称时可能被状态防火墙丢弃或被改源 RST，这类症状只提示方向，须以双向查表和真实源核查确认，不能只看某条规则计数下结论；直连 SSH「建连成功但无横幅、ping 通」是同一类不对称的可能签名。

## 公网/内网穿透流程

当前没有可假定的 IPv6 入站路径：wy100 本机没有全球单播 IPv6 地址，也没有 IPv6 默认路由（查表为 Network unreachable）；eduGateway eth1 只有 ULA 与链路本地地址；11.1 虽有全球单播地址，br-lan 未见。DDNS 与外部访问未经验证，不要按旧地址假定可达。chenPC 经 GRE 到 eduGateway 的入站路径只适用于本机（见关键路径），不是整段 11.x 的公网暴露方式。

**100.1 加 3cat 实例（转发监听端口到目标）：**

```bash
ssh -p 23333 root@192.168.100.1
uci set 3cat.<名字>=instance
uci set 3cat.<名字>.enabled='1'
uci set 3cat.<名字>.listen_addr='::'
uci set 3cat.<名字>.listen_port='<公网端口>'
uci set 3cat.<名字>.dest_addr='<目标 IP>'
uci set 3cat.<名字>.dest_port='<目标端口>'
uci set 3cat.<名字>.protocol='tcp'
uci set 3cat.<名字>.firewall='1'
uci commit 3cat
service 3cat restart # 已通过 luci-app-3proxy 配置好服务
```

**100.100 加 GOST（是 socks `:20080` / ss `:20090` 独立入口，不是 3cat 转发链的中间跳）：**
```
/etc/gost/gost.yaml # 编辑配置
service gost restart # 已通过 luci-app-gost 配置好服务
```

100.100 访问 chenPC 走 GRE（`192.168.11.192/32 via 172.16.69.2`），访问 11 网段其他设备走 EasyTier tun0，不需要额外操作。

## 验证命令

```bash
# 检查路由器上 OpenClash 状态
ssh root@<路由器IP> 'ps | grep clash | grep -v grep; uci show openclash | grep -E "enabled|mode"'

# 列出 OpenClash 配置
ssh root@<路由器IP> 'ls -la /etc/openclash/config/'

# 检查网络接口
ssh root@<路由器IP> 'ip -4 addr show | grep inet | grep -v 127.0.0.1'

# 检查路由表
ssh root@<路由器IP> 'ip route show'

# 检查 EasyTier 状态
ssh root@<路由器IP> 'ps | grep easytier | grep -v grep; ip addr show tun0'

# 检查 EasyTier 路由表
ssh root@<路由器IP> 'easytier-cli route'

# 检查 EasyTier peers
ssh root@<路由器IP> 'easytier-cli peer'

# 测试 13.1 → 11.192 连通性（默认源是 ET 地址，另测 LAN 源）
ssh root@192.168.13.1 'ping -c 3 192.168.11.192; ping -I 192.168.13.1 -c 3 192.168.11.192'

# 测试 100.100 → 11.192
ssh root@192.168.100.100 'ping -c 5 192.168.11.192'

# 查看 100.100 的 EasyTier proxy_network
ssh root@192.168.100.100 'uci get easytier.@easytier[0].proxy_network'

# 查看 hp-server 的 校园网自动认证 状态
ssh ubuntu@192.168.11.131 'systemctl status custom-edu-auto-auth.service'

# 查看 hp-server 断网监控日志
ssh ubuntu@192.168.11.131 'journalctl -u custom-edu-watch.service -f'

# 查看 hp-server 的策略路由（主表不应再有 10.0.0.0/8 via GRE；grep 无输出返回 1 属正常）
ssh ubuntu@192.168.11.131 'ip rule show; ip route show table 100; ip route get 10.144.13.1'

# 查看 chenPC 静态路由
ssh chen@192.168.11.192 'ip route show | grep "proto static"'

# chenPC /32 专项核查
ssh root@192.168.13.1 'ping -I 10.144.13.1 -c 3 192.168.11.192; ping -I 192.168.13.1 -c 3 192.168.11.192'   # 两源都必须通
ssh root@192.168.100.100 'ip route get 192.168.11.192; uci get easytier.@easytier[0].proxy_network; uci show firewall | grep -E "easytierzone.masq|@zone\[1\].masq"'   # .192 应走 GRE，masq 两项应为 0
ssh root@192.168.11.1 'ip route get 192.168.11.192; ip route get 172.16.69.1'   # .192 应走 br-lan，GRE 端点不应经 hp
ssh ubuntu@192.168.11.131 'ip rule show; ip route show table 100; ip route get 10.144.13.1'   # 规则 100 应只匹配 from 192.168.11.192；hp 本机 ET 经 11.1
```
