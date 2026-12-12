# 日记/待办/文章

## 规则

- 新条目都从 `source/_posts/_template/post.md` 作为严格模板。
- 待办住在日记文件里。
- 日记文件名 `YYYY.MM.DD.md`（补零，如 `2026.02.02.md`）。
- 待办就是日记中 `- [ ]` 一条一项，子任务加缩进。有进展直接在原来的地方改，不新加一条待办。
- front matter 的`abbrlink` 由 CI 生成，不要手填。

### 查：

```bash
ls -t ~/Documents/dev/.blog/source/_posts/????.??.??.md | head -4 | xargs cat
```

需要把没做完的挑出来。

### 记：

1. 今天日期写成 `YYYY.MM.DD`
2. 今天的日记已存在 → 往末尾追加 `- [ ] #AI 内容`
3. 不存在 → 新建今天的日记，再加这一行

## Markdown 风格

- 宽松换行：句子之间一个换行，不要双空格硬换行
- 行内数学 `$...$`，块级 `$$...$$`；不要 `\(...\)` `\[...\]`

## 可用标签（只用这些）

`AI` `Android` `JavaScript` `Linux` `PVE` `PlatformIO` `Telegram` `TipsTricks` `Web3` `Windows` `云服务` `加密货币` `博客` `好文` `好软件` `学习` `嵌入式` `我的电脑` `技术` `教程` `日常` `游戏` `玩机` `电子` `程序`

## `#AI` 标记

新内容应带 `#AI`：新文章在 front matter 标签加 `- AI`；新待办写 `- [ ] #AI 内容`。
