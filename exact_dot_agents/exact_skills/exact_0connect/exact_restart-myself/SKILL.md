---
name: restart-myself
description: USE when restarting the agent itself, the shell, or the session. For closed-loop verification.
---

# restart-myself

只重启出问题的那层：

### agent 本身

`systemctl --user restart dsh-web.service`

DSH 自己的 Pluign 如果没有 hot reload 常常需要重启自己。

重启后会话自动继续。

### 重启 GNOME

- 用户常驻会话 = `loginctl` 里 `CLASS=manager`。
- 图形会话 = `CLASS=user SEAT=seat0`；`State=closing` 是旧残骸，`CLASS=greeter` 是登录界面，都不是目标。

```bash
loginctl --help
loginctl terminate-session <seat0-active-user-id>
```

## 关于 GNOME 扩展

读日志别先按关键词过滤：会漏掉。先按 PID 宽读 `journalctl --user -b | grep "gnome-shell\[<pid>\]"`，扩展错误以 `GetExtensionErrors` 为准；`show` 的 ERROR 可能是旧缓存，新 PID + 错误列表空才算干净。

`gnome-extensions show` 为 ACTIVE、错误列表空且新 PID 日志。

