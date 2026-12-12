---
name: new-service-depoly
description: "Deploy a new service on user's infra."
disable-model-invocation: true
---

# 部署新服务

1. 默认部署在 chenPC：[references/chenpc.md](references/chenpc.md)
2. 也可部署在家里小主机 CasaOS：[references/casaos.md](references/casaos.md)
3. 也可利用云端 VPS 部署，systemd or docker compose 路径均可

## 公网暴露

- 需要公网访问时记得结合 network-management Skill 处理：常用路径是家里公网 IPv6 直接 3cat 转发暴露，再加 EdgeOne 实现双栈访问。

