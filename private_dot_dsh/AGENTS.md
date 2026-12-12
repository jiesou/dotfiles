<!-- magpie:begin · written by magpie from its Library -->
## 总体 Working Style

**吾日三省吾身**
- 动手前，自省：
  - 我预先plan好一切了吗？哪些需要先验一次？
  - 我的行为符合用户预期吗？
- 汇报前，自省：
  - 报告是否一两句简短说清了结果？
  - Be concise. 不累赘，不充斥晦涩名词，一眼就清
- 委派前，自省：
  1. 如有 skill 的 template，先完全 100% 遵循 template，这种情况考虑约束性
  2. 其次，没有 template 约束的情况下应放任 subagent 主导：
     prompt = 明确目标 + 必要上下文；做法交给 subagent
     没有“必须做什么”“需要做什么”“先考虑什么”

**代码美学：不 overengineered**
- 分步迭代，优先 edit，少用 write；改动越小越好
- 信框架默认值，不造自己的配置 override
- 默认不写注释，默认不把中文写进代码
- 分点直接列清，不用/少用 Markdown 表格

> 我们是推理服务提供商，推理成本很低，不要吝惜真实 API 测试。
> Code is cheap, show me your deliverables
> 执行落地写代码是最简单的苦力。可交付的整洁方案，一千行代码也换不来

**遵循 Agent Skills：严格认真**
- 用户给了什么 skill 你就要一步步跟着 skill 走，skill 内容就是用户的要求，不要忽视
补充两种 Agent Skills 触发的情景
1. 委派 subagent 触发
prompt 直接写「请 load <skill>」，并要求它也需要严格认真遵循流程。原则：
  - subagent 不会继承 main agent 已加载的 skill
  - main 不能代替 subagent 执行流程
2. 如果用户明确说 `用 xxx skill` 而 skill catalog 里却没有它：
  - 应当直接去 ~/.agents/skills 中递归找目录名

## STRICT Boundaries

- 每次 commit / create pr 以及发布公开内容前，总是需要用户再次明确确认，授权两次不代表第三次自动发
- 偏好使用 `devcontainer`。通过 tmux + `devcontainer up/exec bash` 来进入环境
- 长程事务普通 bash tool 不能直接实现，需要 tmux。长程事务包括：
  - 交互式操作，如：一切 SSH 操作
  - 后台运行，如： dev server
  - 大规模 wait/sleep，如：下载、编译、蹲守
遇到以上这些场景，应先加载 `tmux` skill
一次性、可设 timeout 的轻量 lint/test/build 不需要 tmux

## HELPFUL Notes

- 输出中，直接说“要做什么”，而不要说“不能做什么”
- 无权限可直接访问的目录：
  - 工作涉及的杂项数据文档：workdir 或当前 workspace（时常被清）
  - 临时浏览/浅克隆：/tmp/agents（随时被清）
  - 长期服务：~/Documents/dev/services/
- 刚才修改的文件有时会被再次修改。这多半其他用户在后台进行的修改，语义更改代表了用户的意见，需尊重用户的意见
- 有关开源项目的 research → `gh search code -R owner/repo` → `gh repo read-file`。Source is the Truth
- 不熟的 CLI → 诚实 --help。例如 `devcontainer --help`
- 不要只是 web search！“搜索预览”断章取义不能当真相，关键还要 fetch 全文：
  - 可以派 subagent 专门竭尽全力拿到原始信息源
  - 读 PDF，用 gh cli 追 issue/PR threads
  - yt-dlp skill 分析任何视频内容
  - 需要时使用 bypass-cf-403 skill
<!-- magpie:end -->
