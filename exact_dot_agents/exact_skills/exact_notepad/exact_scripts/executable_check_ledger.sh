#!/usr/bin/env bash
# 只看本轮新建 / 改动的账目：有问题就报，没问题静默退出 0
set -uo pipefail

dir=${1:-$HOME/Documents/dev/.blog/source/_posts/_ledger}
cd "$dir" || { echo "找不到账本目录: $dir" >&2; exit 2; }

if git rev-parse --git-dir >/dev/null 2>&1; then
  changed=$(git ls-files -m -o --exclude-standard -- '*.md')
else
  echo "警告: 不在 git 仓库内，退化为检查全部账目" >&2
  changed=$(ls -- *.md)
fi

if [ -z "$changed" ]; then
  echo "没有改动的账目"
  exit 0
fi

bad=0
report() {
  printf '%s: %s\n' "$1" "$2"
  bad=$((bad + 1))
}

dups=$(grep -rh '^> ' --include='*.md' . | sort | uniq -d)
accounts='支付宝|微信|电子小荷包|广发万事达|农商银行|兴业运通|理财投资'

while IFS= read -r f; do
  [ -f "$f" ] || continue
  name=${f##*/}

  grep -q '^账簿分类:' "$f" || report "$f" '缺账簿分类'

  case $name in
    对敲-* | 报销-* | 已退款-* | 退款-*)
      grep -q '\[\[' "$f" || report "$f" '特殊账缺 [[链接]]'
      ;;
  esac

  grep -qE '[（）：；，、【】《》]' <<<"$name" && report "$f" '文件名含中文标点'

  n=$(grep -c '^> ' "$f")
  if [ "$n" -gt 1 ]; then
    if [[ $name =~ ×([0-9]+)\ 笔 ]]; then
      [ "${BASH_REMATCH[1]}" -eq "$n" ] || report "$f" "声明 ×${BASH_REMATCH[1]} 笔，实际 $n 个单号"
    else
      report "$f" "有 $n 个单号，文件名缺 ×N 笔"
    fi
  fi

  while IFS= read -r serial; do
    grep -qxF -- "$serial" <<<"$dups" && report "$f" "交易单号重复 $serial"
  done < <(grep '^> ' "$f")

  while IFS= read -r target; do
    [[ $target =~ ^($accounts)$ ]] && continue
    [ -f "$target.md" ] || report "$f" "悬空链接 [[$target]]"
  done < <(grep -oh '\[\[[^]]*\]\]' "$f" | sed 's/\[\[//;s/\]\]//' | sort -u)

  while IFS= read -r msg; do
    report "$f" "$msg"
  done < <(awk '
    function abs(x) { return x < 0 ? -x : x }
    /^合计/ { heji = $2; has = 1 }
    /^[0-9][0-9]-[0-9][0-9][ \t]+[-+]?[0-9]/ { tot += $2; n++ }
    /^账簿金额:/ { amt = $2 }
    END {
      if (!has) exit 0
      if (n && abs(heji - tot) > 0.005) printf "合计 %s ≠ 明细之和 %.2f\n", heji, tot
      if (amt != "" && abs(amt - heji) > 0.005) printf "账簿金额 %s ≠ 合计 %s\n", amt, heji
    }' "$f")
  while IFS= read -r line; do
    report "$f" "未加引号 ${line#*:}"
  done < <(grep -nE "^(date|账簿账户|账簿分类): *[^' ]|^  - [^' ]" "$f")
done <<<"$changed"

if [ "$bad" -eq 0 ]; then
  echo "改动的 $(wc -l <<<"$changed") 份账都干净"
  exit 0
fi
echo "共 $bad 条要修"
exit 1