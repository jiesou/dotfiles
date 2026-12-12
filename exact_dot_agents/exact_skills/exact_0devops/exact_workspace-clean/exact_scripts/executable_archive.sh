#!/usr/bin/env bash
# 把顶层条目移入 archived/<今天>/。参数是「必须留在顶层」的名字；-n 只看不搬。
# workspace 根的 archive.sh 是指向本文件的 symlink，只改这里。
# 退出码: 0 成功/无需归档；1 用法或守卫错误；2 有 mv 失败；3 有目标重名冲突。
set -euo pipefail
shopt -s dotglob nullglob

dry=0
all=0
names=()
if [ "$#" -eq 0 ]; then
  echo "必须点名要留在顶层的名字；确认全搬再用 --all；加 -n 只预览" >&2
  echo "用法: bash archive.sh [-n] 名字... | --all" >&2
  exit 1
fi
literal=0
for k in "$@"; do
  if [ "$literal" -eq 0 ]; then
    case "$k" in
      --) literal=1; continue ;;
      -n|--dry-run) dry=1; continue ;;
      --all) all=1; continue ;;
      -*) echo "不认识的选项: $k（要删的名字以 - 开头时写在 -- 之后）" >&2; exit 1 ;;
    esac
  fi
  k="${k#./}"
  while [[ "$k" == */ ]]; do k="${k%/}"; done
  k="${k#./}"
  case "$k" in
    .|..) echo "不接受 . 或 .." >&2; exit 1 ;;
    */*) echo "只接受顶层条目名，不接受路径: $k" >&2; exit 1 ;;
  esac
  if [ ! -e "$k" ] && [ ! -L "$k" ]; then
    echo "点名项不存在: $k" >&2
    exit 1
  fi
  names+=("$k")
done
if [ "$all" -eq 1 ] && [ ${#names[@]} -gt 0 ]; then
  echo "--all 不能与具体名字混用" >&2
  exit 1
fi
if [ "$all" -eq 0 ] && [ ${#names[@]} -eq 0 ]; then
  echo "没给要留在顶层的名字（裸 -- 或只有 -n 不算确认）；全搬请用 --all" >&2
  exit 1
fi
if [ "$dry" -eq 1 ] && [ "$all" -eq 0 ] && [ ${#names[@]} -eq 0 ]; then
  echo "预览也要给名字（或 --all），否则等于隐式全搬" >&2
  exit 1
fi

if [ ! -e .git ]; then
  echo "当前目录没有 .git（这里是 $(pwd)），不像 workspace 根，拒绝执行" >&2
  exit 1
fi
if [ ! -e archive.sh ] && [ ! -L archive.sh ]; then
  echo "当前目录没有 archive.sh（这里是 $(pwd)），不像 workspace 根，拒绝执行" >&2
  exit 1
fi
top=$(git rev-parse --show-toplevel 2>/dev/null || true)
if [ -z "$top" ]; then
  echo "这里不是 git 仓库根（$(pwd)），拒绝执行" >&2
  exit 1
fi
if [ "$top" != "$(pwd -P)" ] && [ "$top" != "$(pwd)" ]; then
  echo "这里是 $top 的子目录，不是 workspace 根，拒绝执行" >&2
  exit 1
fi
if [ -L archived ]; then
  echo "archived 是 symlink（-> $(readlink archived)），会把东西搬出工作区；停下问用户" >&2
  exit 1
fi
if [ -e archived ] && [ ! -d archived ]; then
  echo "archived 已存在但不是目录，停下问用户" >&2
  exit 1
fi
if [ -d archived ] && [ "$(stat -c %d .)" != "$(stat -c %d archived)" ]; then
  echo "archived 与顶层不在同一设备，mv 会变成拷贝，拒绝执行" >&2
  exit 1
fi

keep=(.git .gitignore 已删除.md archive.sh archived)
if [ ${#names[@]} -gt 0 ]; then keep+=("${names[@]}"); fi
is_kept(){
  local x
  for x in "${keep[@]}"; do [ "$x" = "$1" ] && return 0; done
  return 1
}

todo=()
for f in *; do
  is_kept "$f" && continue
  todo+=("$f")
done
if [ ${#todo[@]} -eq 0 ]; then
  echo "顶层已只剩保留项，无需归档"
  exit 0
fi

for f in "${todo[@]}"; do
  hit=$(find "./$f" \( -name .git -o -name '*.git' -o -name .hg -o -name .svn \) -print -quit 2>/dev/null || true)
  if [ -n "$hit" ]; then
    echo "待搬条目 $f 里含仓库: $hit —— 搬走会断 worktree/submodule 链接；先问用户，或把它点名留下" >&2
    exit 1
  fi
done

d="archived/$(date +%F)"
if [ -L "$d" ] || { [ -e "$d" ] && [ ! -d "$d" ]; }; then
  echo "$d 是 symlink 或不是目录，停下问用户" >&2
  exit 1
fi
if [ "$dry" -eq 1 ]; then
  dconflict=0
  for f in "${todo[@]}"; do
    if [ -e "$d/$f" ] || [ -L "$d/$f" ]; then echo "会冲突: $d/$f 已存在 ← $f"; dconflict=$((dconflict+1)); else echo "会移入: $f"; fi
  done
  [ "$dconflict" -eq 0 ] || exit 3
  exit 0
fi

moved=0 failed=0 conflict=0 created=0
for f in "${todo[@]}"; do
  if [ -e "$d/$f" ] || [ -L "$d/$f" ]; then
    echo "冲突: $d/$f 已存在，$f 留在原地" >&2
    conflict=$((conflict+1))
    continue
  fi
  if [ ! -d "$d" ]; then
    if ! mkdir -p "$d"; then
      echo "建桶失败: $d；已搬 $moved 项，剩余留在顶层" >&2
      exit 2
    fi
    created=1
    chmod 700 archived 2>/dev/null || true
  fi
  if mv -- "$f" "$d/"; then
    moved=$((moved+1))
  else
    echo "失败: $f" >&2
    failed=$((failed+1))
  fi
done
if [ "$created" -eq 1 ] && [ -d "$d" ]; then chmod 700 "$d" 2>/dev/null || true; fi
if [ "$created" -eq 1 ] && [ -d "$d" ] && [ -z "$(ls -A "$d")" ]; then rmdir "$d"; fi
echo "移入 $d: $moved 项；冲突: $conflict 项；失败: $failed 项"
echo "顶层现有 $(ls -A | wc -l) 项: $(ls -A | tr '\n' ' ')"
[ "$failed" -eq 0 ] || exit 2
[ "$conflict" -eq 0 ] || exit 3
