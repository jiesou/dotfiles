---
name: notepad
description: "User's memory base at ~/Documents/dev/.blog/source/_posts for journal/todos, ledger and notes."
---

# Notepad

`~/Documents/dev/.blog/source/_posts/` 是用户的博客仓库

公开仓库，动手前先 `git pull`

`source/_posts/*.md`：博客文章，`published: false` 即不发布
`source/_posts/YYYY.MM.DD.md`：日记 / 待办，不发布
`source/_posts/_ledger/`：记账账本，一笔一档，不参与渲染
`source/_posts/_boxes/`：项目卡片，独立渲染逻辑
`source/_posts/_template/`：模板与归档，不手改

## 找东西

直接在目录里 grep 即可

### 查待办

```bash
ls -t ~/Documents/dev/.blog/source/_posts/????.??.??.md | head -4 | xargs cat
```

## 记账

详见 `references/ledger.md`

## 日记/待办/文章

详见 `references/journal.md`

## 提交

```bash
git commit -S -m "Agent: <desc>"
```

一律确保 -S

完成后可以帮用户直接 commit & push
