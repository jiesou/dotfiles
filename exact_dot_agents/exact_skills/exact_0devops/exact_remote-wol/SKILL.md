---
name: remote-wol
description: Wake chenpc.lan or chentpl15.lan via Wake-on-LAN.
disable-model-invocation: true
---

# Remote WoL

## 固定值

### 路由器

- `inno11`：`192.168.11.1`
- `wsc13`：`192.168.13.1`
- SSH key：`~/.ssh/servers_id_jiesou_ed25519`

### 主机

- `chenpc.lan`
  - 有线 `enp9s0`：`50:EB:F6:22:DE:BD`
- `chentpl15.lan`
  - 有线 `enp2s0f0`（Dock）：`38:F3:AB:96:4E:10`
  - Wi-Fi `wlp3s0`
    - 物理 MAC：`14:5A:FC:11:28:9F`
    - 11.x 的 SSID：`CE:B1:6A:F1:A2:94`
    - 13.x 的 SSID 603：`6E:C6:02:B5:FA:90`

### MAC 规则

- 不同网卡 MAC 不同
- 有线 MAC 固定
- Wi-Fi 由 NetworkManager `stable-ssid` 按 SSID 生成，所以连不同 WiFi 时 MAC 不同
- 笔记本在哪个网段，就从哪个网段的路由器唤醒；EasyTier/VPN/跨网段不行

## 做法

1. 先判断目标机当前在哪个网段
   - 看 SSH 目标 IP，或看对应路由器 `/tmp/dhcp.leases` 里的 lease
   - lease 里的 MAC 就是该网段当前 Wi-Fi MAC，不一致时以 lease 为准
2. 用该网段路由器的 `etherwake` 在 `br-lan` 发 magic packet
   - 目标 MAC 用上表对应网卡/SSID 的那个值，Wi-Fi 不确定时优先 lease 里的值
3. 等待 5–15 秒后 SSH 验证
   - 台式机若是锁屏状态，用 `loginctl unlock-sessions`
4. 需要时再查服务状态

## 备注

- 笔记本在 11.x 和 13.x 都出现过，唤醒路由器要跟当前网段一致。
- 若笔记本上有 `nosleep` 或正在跑的 `uupd` 持有 `handle-lid-switch`，合盖不一定会 suspend。
- 唤醒失败只能按电源键，测试时人在旁边。
