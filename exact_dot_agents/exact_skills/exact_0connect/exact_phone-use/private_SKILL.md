---
name: phone-use
description: "USE when you need to control the user's own Android phone."
disable-model-invocation: true
---

# Phone Use

Scripts run by `uvx phone-harness`.

```sh
export PHONE_HARNESS_HOME=/tmp/agents/phone-harness-home   # ~/.local/state is read-only under the sandbox
uvx phone-harness <<'PY'
# task: <the user's request, one sentence>
# step: what this script does
open_app("Settings")
print([o["text"] for o in screen()][:10])
PY
```

- Do not add an MCP server for this; the CLI is the whole interface.
- This is the user's daily phone with Alipay and WeChat signed in. Any tap that pays, transfers, deletes, posts, or approves a 2FA prompt: describe it and get a yes first.
- Driving the phone by hand and it is locked, or Wi-Fi adb dropped after a doze: `~/Documents/dev/services/k60-phone-control/unlock.sh` (`unlock.sh serial` brings adb back). `./bill` does both for itself.
- The phone hops between the `192.168.11.x` network and `192.168.13.177`, so its IP is not fixed: `~/.ssh/config` names `Redmi-K60` as `192.168.11.175` today, and a hop strands ssh and Wi-Fi adb (`<ip>:5555`) on the stale address. If connect/unlock times out, rediscover the phone on the other network and update the ssh `HostName` / reconnect adb to the new address instead of retrying the last IP.
- Leave the phone as you found it: asleep, not parked on some app.

## Bills → ledger

`~/Documents/dev/services/k60-phone-control/bill` walks both bill lists page by page and owns the phone while it does: wake, unlock, Hail freeze dialog, adb, end of list, screen off at the end. A week of bills takes five to ten minutes, so run it as a normal command, not in tmux. Rows outside the window are read but not opened, which is most of the saving.

```sh
cd ~/Documents/dev/services/k60-phone-control
BILL_FROM=2026-11-23 BILL_TO=2026-11-30 ./bill
```

It walks from the top of each list and reads down to `BILL_FROM`, so pages are never skipped. Run it again and it continues: rows already in the file keep their detail and are not reopened. A run stops after 25 pages. A week of bills takes about five minutes, most of it opening each Alipay row.

Everything it writes goes to `/tmp/agents/bill/` — the one place every sandbox can write, and gone on reboot:

- `alipay_<from>_<to>.json` — `items[]`, one per transaction, each opened on the phone so the detail is in it: `date`, `time`, `title`, `amount` (支出 negative), `txn` (交易单号), `mch_txn` (商家订单号), `product`, `payee`, `payment` (哪个账户付的), `paid_at` (到秒), `category` (支付宝自己的分类), `status` (交易成功 / 等待确认收货 / 退款成功 …), `order_amount`, `kind` (支出 / 收入 when the detail spells it out). Reading the same window again adds to the file.
- `wechat_<from>_<to>/NN.png` — one screenshot per page of the WeChat list. WeChat exposes no accessibility text, so there are no rows to parse; the image is the bill.
- the last line of stdout — `{"alipay": {pages, rows, complete, oldest}, "wechat": {pages, end}, "alipay_rows": …, "wechat_shots": […]}`: how many pages this run covered, how many rows the file holds now, whether it reached `BILL_FROM` (else run it once more), and the oldest date it did reach.

WeChat has no text at all, so the newest 12 pages of its list come back as images and `end` says whether the list ended before that; older pages are not captured.

Turning these into ledger entries is the notepad skill's job (`references/ledger.md`).
