---
name: workspace-clean
description: "整理 workspace 顶层形状、归档整个工作区（需手动触发）。"
disable-model-invocation: true
---

# workspace-clean

本 skill 不会被自动触发，需显式 load。

先出计划，等用户**明确拍板**再动手；没收到答复就停着。

顺序固定：**定顶层 → 盘点 → 判定 → 预检（敏感文件 / 引用）→ 执行 → 验收**。
执行顺序也固定：**先清「点名目录内部的残留」→ 再跑 `archive.sh` 搬顶层**。顶层条目一律走归档，不直接 trash。

## 目标形态

开工问两件事：

1. 「顶层只留哪几个条目」—— 名字原样记下，不改名、不归类。给的是路径（如 `projects/foo`）就回头再问，只接受顶层名。
2. 「有没有哪个目录要清掉里面的残留？清完是继续保留，还是也归档？」—— 没点名要清的目录，内部一律不动。

第 2 问里答「清完继续保留」的目录，**必须并入第 1 问的 keep 名单**（`archive.sh` 的参数与验收的 `keep=(...)` 用同一份），否则脚本会把它整目录搬走。

- **清理不是重分类。** 不许顶层自创分类目录（`projects/`、`notes/`、`cfg/`…）；项目内部原结构不动。唯一例外是脚本建的 `archived/<日期>`。
- **点名项永不 trash**；只有第 2 问里点名要清内部的目录，才按「删除」一节处理。
- 没被点名的条目一律 `mv` 进 `archived/<日期>/`；归档只看点名项，与「能不能删」是两件事。
- 根 `.git` 留原地，永不搬、不删；`.gitignore`、顶层 `已删除.md`、`archive.sh`、`archived` 也由脚本固定保留，所以最终形状是 `X + 这些项里实际存在的`（本机常见只有 `.git`、`archived`、`archive.sh`）。
- 根 `archive.sh` 是指向 `~/.agents/skills/0devops/workspace-clean/scripts/archive.sh` 的 symlink。分三种情况：
  - 缺失 → `ln -s <skill目录>/scripts/archive.sh archive.sh`
  - 存在但不是 symlink → **停下问用户**，别 `ln -sf` 覆盖真文件
  - 是 symlink 但断链 → 报出目标，问用户是修还是重建
- 归档会让根仓库多出 untracked：`.gitignore` 没忽略 `archived/`（或根本没有 `.gitignore`）时提醒用户，别擅自改。
- 只在带 `.git` 的 workspace 根用；没有 `.git`、或正处在某个仓库的子目录里，直接停。

## 盘点

```bash
pwd -P
test -e .git || { echo "不是 workspace 根，停"; exit 1; }
[ -e archived ] && [ ! -d archived ] && { echo "archived 不是目录，停下问用户"; exit 1; }
[ -L archived ] && { echo "archived 是 symlink，停下问用户"; exit 1; }
bt=/tmp/ws-before.$(basename "$PWD").$$
mkdir -p "$bt"; echo "$bt"    # 同一个 workspace 重跑会另建一份，别让「前」被覆盖
ls -A | sort > "$bt/before.list"
du -sh -- * .[!.]* > "$bt/before.size" 2>/dev/null
echo "（before.size 记的是顶层各项当时的体积，汇报表用它）"
find . -maxdepth 1 -mindepth 1 ! -name archived -exec du -sh {} + | sort -rh | head -50
find . -path ./archived -prune -o -name node_modules -prune -o \( -name .git -o -name '*.git' -o -name .hg -o -name .svn \) -print   # 仓库标记
find . -path ./archived -prune -o -name node_modules -prune -o -name .git -prune -o -type f -size +20M -printf '%s\t%p\n' | sort -rn | head -20
```

「前」的清单与体积落在 `$bt`，汇报用它对比；`head` 会截断，别把输出当全集；`archived/` 只增不减，不算待清理对象。

## 能不能 trash

**含 `.git` 的条目一律不 trash**（含裸仓 `*.git`、`.hg`、`.svn`）：ignored 的数据集、只剩 reflog 的提交、linked worktree、submodule 里的内容，clone 都拿不回来。要删仓库是用户自己的动作。

**这类条目连归档也要先问**：`mv` 会把 worktree/submodule 的链接弄断。`archive.sh` 遇到待搬条目里含 `.git` 会在预览阶段直接拒绝并列出命中项 —— 这时**停下，问用户**：把它加进 keep 名单，或者由用户自己处理。不要手工 `mv`，那就是脚本刚拒绝的动作。

```bash
find . -maxdepth 1 -mindepth 1 \( -name .git -o -name '*.git' -o -name .hg -o -name .svn \) -print
```

其余条目按这些判：

- `node_modules` / `.venv`：同一项目根有真锁文件（`package-lock.json`、`pnpm-lock.yaml`、`yarn.lock`、`poetry.lock`、`uv.lock`）才算可重建；只有 `pyproject.toml` 不算
- 符号链接型 `node_modules`：永远保留，删了断链且不省空间
- 下载物：同一目录或同一份笔记里有 URL 才算
- 0 字节：只有未跟踪的才算残留。要在文件所属的那个仓库里用**仓库相对路径**查：`git -C <repo> ls-files --error-unmatch -- "<repo 相对路径>"`（嵌套仓库用它自己的 `-C`）；路径写错和未跟踪返回码一样，报错信息里带 `Did you forget` 时要先怀疑路径。非 git 目录按用途判断
- 上面没覆盖到的一律**保留**；点名项、`已删除.md` 永不 trash

## 下载物只留一条链接

URL 记下来再丢本体；捞不到 URL 就保留。

```bash
grep -rnoIE 'https?://[^ )"<]+' --exclude-dir=archived --exclude-dir=.git \
  --exclude-dir=node_modules . | sort -u
```

- `-o` 遇括号会截断，别把截断结果抄进墓碑；URL 只认同目录或同一份笔记里的
- 内容已转写进笔记（PDF → md）算「内容留住了」；仍无 URL 也要说明来源
- 带凭据的 URL 只记「已记链接」，不往汇报里贴

## 敏感文件（删除 / 归档之前）

```bash
find . -path ./archived -prune -o -name node_modules -prune -o -name .git -prune -o \
  \( -name '.env*' -o -name '*token*' -o -name '*secret*' -o -name '*.key' -o -name '*.pem' \
  -o -name '*.p12' -o -name '*.keystore' -o -name 'id_rsa' -o -name 'id_ed25519' \
  -o -name '.netrc' -o -name '.pgpass' -o -name 'credentials.json' -o -name 'credentials' \) -print
```

这是粗筛：`*token*` 会误伤 `tokenizer.json`，`*.key` 可能只是字典键，symlink 也在结果里（先 `readlink` 看指向，别顺着改到 workspace 外）。

逐个确认后，只对该对象本身改权限（不递归，symlink 一律跳过，否则会改到 workspace 外的真文件）：

```bash
while IFS= read -r f; do
  if [ -L "$f" ]; then echo "跳过 symlink: $f -> $(readlink "$f")"; continue; fi
  if [ -d "$f" ]; then chmod 700 "$f"; elif [ -f "$f" ]; then chmod 600 "$f"; fi
done < <(find . -path ./archived -prune -o -name node_modules -prune -o -name .git -prune -o \
  \( -name '.env*' -o -name '*token*' -o -name '*secret*' -o -name '*.key' -o -name '*.pem' \
  -o -name '.netrc' -o -name '.pgpass' -o -name 'credentials' \) -print)
```

普通文件改成 600 **不会**弄脏仓库：git 只记可执行位，644→600 它看不见；只有把可执行位翻掉才会。所以已跟踪的 `.env`、`credentials` 照样要改，改完提醒用户轮换凭据。

## 核引用（删除 / 归档之前）

```bash
f=<要删或要搬的名字>
[ -n "$f" ] || { echo "先填 f，空 pattern 会匹配所有行"; exit 1; }
grep -rnwF --include='*.md' --include='*.sh' --include='*.py' --include='*.json' \
  --include='*.yaml' --include='*.yml' --include='*.ts' --include='*.tsv' \
  --include='*.go' --include='*.rs' --include='*.c' --include='*.h' --include='*.html' \
  --include='Makefile' --include='Dockerfile' --include='*.toml' --include='*.cfg' \
  --include='*.txt' --include='*.ini' --include='*.conf' --include='.env*' --include='*.service' \
  --include='*.js' --include='*.jsx' --include='*.tsx' --include='*.vue' --include='*.java' \
  --include='*.rb' --include='*.php' --include='*.xml' --include='*.plist' \
  --exclude-dir=node_modules --exclude-dir=archived --exclude-dir=.git --exclude-dir=.venv \
  --exclude-dir=dist --exclude-dir=build --exclude-dir=target --exclude-dir=vendor \
  -- "$f" .
```

命中在 `$f` 自己子树里不算外部引用。外部有引用时**先问用户**是否把它改成点名保留；别为了凑顶层形状硬搬，也别删了再问。它只覆盖仓库内列出的这些文本文件，且 `grep -r` 不跟随 symlink：外部 systemd/cron、无扩展名脚本、二进制里的路径、指向待搬目录的软链都不在覆盖内，拿不准就问用户。

## 删除（只清点名目录内部的残留）

```bash
d=<dir>
find "$d" \( -name .git -o -name '*.git' -o -name .hg -o -name .svn \) -print   # 有输出就停
```

逐项删、删一项核一项，每项都先按上面的判据过一遍：

```bash
du -sh -- "$d/<名字>"        # 先记下原大小，汇报要用（trash 后查不到）
gio trash -- "$d/<名字>"
[ ! -e "$d/<名字>" ] && [ ! -L "$d/<名字>" ] && echo 已删 || echo "没删掉，停下来报告"
```

- 名字带空格要加引号；判定为保留的一个都不碰。
- `gio trash` 被拦：**保留原物，汇报里标「未删除」**；别手工 `mv`，也别把它塞进归档（归档只收顶层名，子路径会被拒）。
- 墓碑写在**实施清理的那个目录**里（`<目录>/已删除.md`，`>>`）：该目录随后若被归档，墓碑随它进 `archived/`；若是点名保留项，墓碑就留在原地。根目录不产生 `已删除.md`。
- 被脚本按路径引用的大文件：先改引用再删，改不动就保留。symlink、硬链接都不要碰。
- **禁止 `gio trash --empty`**：里面混着用户手动删的东西。
- 别额外生成 manifest 汇总文件。

## 归档（参数 = 要**留在**顶层的名字）

必须两步，先预览：

```bash
cd <workspace> && bash archive.sh -n 高职大学选择     # 换成拍板的名字
```

预览出现「会冲突」就先解决；预览只反映当时那一刻的顶层，之后新增的条目也会被搬走 —— 预览与真跑之间别再往顶层放东西，跑前重看一次 `ls -A`。

```bash
cd <workspace> && bash archive.sh 高职大学选择
```

搬之前对每个将被搬的顶层名字跑一遍「核引用」；命中外部引用就先问用户，别硬搬。

`--all` 是另一回事，**会把所有没点名的东西都搬走**（`.git`、`.gitignore`、`已删除.md`、`archive.sh`、`archived` 仍在），单独确认后再用；也支持先 `-n --all` 预览：

```bash
cd <workspace> && bash archive.sh -n --all     # 先看会搬哪些
cd <workspace> && bash archive.sh --all
```

只接受顶层条目名：`./x/`、`x//` 归一化，带路径的拒绝，名字带空格整体加引号，断链 symlink 可以点名。脚本还会做：拒绝 `.`/`..` 与带路径的名字；拒绝待搬条目里含 `.git`/`*.git`/`.hg`/`.svn`；拒绝 `archived` 或当天桶是 symlink/非目录；拒绝跨设备；拒绝当前目录不是仓库根。它默认还保留 `.gitignore` 和顶层 `已删除.md`。

退出码：1 = 用法错误 / 点名项不存在 / 不像 workspace 根 / `archived` 异常 / 待搬内含仓库 / 跨设备；2 = `mv` 失败或建桶失败（顶层条目是挂载点时也会落到这里）；3 = 同日重名冲突（`-n` 预览也会返 3）。

冲突是**部分已搬的混合态**，冲突项原样留在顶层：由用户决定把 `archived/<日期>/` 里的旧项挪到 `archived/<日期>-2/`，还是留到明天；执行者不改名、不删、不覆盖归档里已有的东西。跨午夜时预览与真跑可能落到不同日期桶，真跑前重看一次。

同卷 `mv` 不释放空间 —— 本 skill 管的是顶层形状；`archived/` 只增不减，清理它要用户另外点名。

## 验收（最后做）

```bash
keep=(高职大学选择)        # ⚠️ 换成拍板要留的名字
want=(.git archive.sh "${keep[@]}")
for f in .gitignore 已删除.md archived; do [ -e "$f" ] && want+=("$f"); done
comm -3 <(ls -A | sort) <(printf '%s\n' "${want[@]}" | sort -u)   # 空才算达标
[ -L archive.sh ] && test -e "$(readlink -f archive.sh)" || echo "archive.sh 需处理：缺失/断链/不是 symlink，分情况按上面三条走"
```

`comm -3` 左列多出来、右列缺失；`want` 里的固定项只有真的存在才该列进去 —— 全新 workspace 没有 `.gitignore`、`已删除.md`、`archived` 时，把它们从 `want` 里删掉再比。

## 坑

- `gio trash` 同一 btrfs 卷，`df` 不变；清空不可逆。
- `mv` 只要求源和目标的**父目录**可写；`d--------x` 残留先 `chmod u+rwx`。同卷 `mv` 是改名不拷贝。
- 目标是 workspace 外时别指望提权，一律同卷 `mv` 进 `archived/`。
- 文档与脚本行为不符时，停下报告，别在任务中途改共享 skill。

## 汇报

一段话给结论（顶层条目前后、`gio trash` 新增多少；同卷 `mv` 回收 0，别报成「省了 X」），再两张表：删了什么（原大小 + 重建方式）、顶层前后对照（对比 `$bt/before.*` 与现状，别把 `archived/` 算进差值）。墓碑写具体用途与重建命令，别留占位符。「整理完了」不算汇报。
