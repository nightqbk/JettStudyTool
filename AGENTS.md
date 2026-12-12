# AGENTS.md

给 AI 助手看的项目说明。面向读者的介绍和操作步骤见 `README.md`。**改任何前端界面前先读 `DESIGN_SYSTEM.md`**（设计 token、组件规范、状态色的唯一权威；token 定义在 `frontend/src/style.css` 的 `:root`）。

## 项目是什么

家庭局域网内使用的小学识字辅助工具，给孩子按统编版语文课本（2024 年修订版一年级）学汉字。运行在用户的 Windows 电脑上，电脑、平板、手机都要能用。

- 后端：ASP.NET Core 10 最小 API（`Program.cs`），SQLite 单文件数据库（`Data/AppDb.cs`），用 `Microsoft.Data.Sqlite` 直接写 SQL，不用 EF Core。
- 前端：Vue 3 + TypeScript + Vite（`frontend/`），使用 Vue Router（hash 模式）、hanzi-writer（笔顺）、pinyin-pro（注音）、浏览器 speechSynthesis（朗读）。
- 前端构建到 `wwwroot/`，由后端托管。端口 5180，不做登录，支持多个孩子档案。

## 常用命令

```powershell
dotnet run --no-launch-profile        # 启动服务，访问 http://localhost:5180
dotnet build --nologo -v q            # 编译后端

cd frontend
npm run dev                           # 前端开发调试，访问 http://localhost:5173，/api 请求转发到 5180
npm run build                         # 先做类型检查，再构建到 wwwroot
```

- 改了前端要执行 `npm run build`；改了后端要重启 `dotnet run`。服务运行时 `dotnet build` 可能因为 exe 被占用而报错，重启服务时会重新生成。
- 重启服务：先找出监听 5180 的进程并结束它（`netstat -ano | grep ":5180 "` 查进程号，`taskkill //PID <pid> //F //T`），再重新启动，然后用 `curl http://localhost:5180/api/meta` 确认返回 200。
- 项目没有自动化测试，也没有测试框架。

## 目录结构

```
Program.cs                      后端全部接口
Data/AppDb.cs                   建表、启动时补列、按文件指纹导入生字表
data/characters.json            生字表的导入文件
data/app.db                     SQLite 数据库（真实学习数据，不要提交）
data/hanzi/                     笔顺数据缓存
frontend/src/
  main.ts                       路由：/ 学字、/chars 字库、/quiz 测验、/wrongbook 错题本、/wrongbook/print 错题打印、/history 记录、/settings 设置
  store.ts、api.ts、types.ts    状态、接口调用、类型
  components/CharCard.vue       字卡（布局最复杂，见下文）
  components/CharEditor.vue     编辑拼音、词语、例句
  components/CharGrid.vue       字库和测验里的字块
  components/QuizStroke.vue     测验里的描红题
  scope.ts                      学习范围（整册、单元、课文）和字所在的课文
  components/ScopePicker.vue    字库/任务共用的树形范围选择器（搜索、单元联动、半选）
  ui.ts                         手机上学字页菜单的开关状态（App.vue 与 StudyView.vue 共用）
  quiz.ts、pinyin.ts、speech.ts、time.ts
  views/WrongPrintView.vue      错题描红打印纸（田字格描红+临摹+填写线，@media print 隐藏导航）
  views/                        其余各页面
  style.css                     全局样式和字体
wwwroot/                        前端构建产物，不要手改
.workbuddy/memory/              项目备忘和每天的工作记录
```

## 接口

| 方法与路径 | 用途 |
|---|---|
| `GET/POST /api/learners` | 孩子档案 |
| `GET /api/books`、`GET /api/books/{bookId}` | 册、单元、课文和生字（带 `learnerId`） |
| `GET /api/chars/{char}`、`PUT /api/chars/{char}` | 字的详情；修改拼音、词语、例句 |
| `PUT /api/learners/{id}/chars/{char}` | 标记会读/会写（`{ known }`、`{ written }`，可单独提交） |
| `PUT /api/learners/{id}/study` | 上报一次学习（开始时间、停留秒数） |
| `GET /api/learners/{id}/study-logs` | 最近 500 条学习记录 |
| `PUT /api/learners/{id}/task-runs` | 上报一次任务执行情况（幂等，键为开始时间） |
| `GET /api/learners/{id}/task-runs` | 最近 100 条任务执行记录（含逐字明细） |
| `POST /api/learners/{id}/answers` | 测验作答，答错进错题本 |
| `PUT/DELETE /api/learners/{id}/wrongbook/{char}`、`GET /api/wrongbook` | 错题本 |
| `POST /api/textbook/import` | 重新导入生字表 |
| `GET /api/hanzi/{char}.json`、`GET /api/meta`、`GET /api/network` | 笔顺数据、导入信息、局域网地址 |

## 数据库

`data/app.db` 里的表：`books`、`lessons`、`lesson_chars`（`level` 为 `write` 会写或 `recognize` 认读）、`chars`、`learners`、`char_status`、`study_log`、`task_runs`、`wrong_book`、`meta`。

- **这是用户的真实数据**，里面有孩子的学习记录。改表结构前先备份到系统临时目录；测试时新建一个临时孩子档案，测完删除，不要动用户自己的档案。
- 表结构在 `Data/AppDb.cs` 里。新增列用 `AddColumnIfMissing`，让旧数据库启动时自动补列。
- `study_log` 的开始时间存 UTC（ISO 8601），显示时在前端转成本地时间（`frontend/src/time.ts`）。`task_runs` 同理，且用 `(learner_id, session_key)` 唯一约束保证上报幂等（`session_key` = 任务开始时间），`detail` 列存逐字明细 JSON。
- `char_status.status` 的值是 `learned`（会读）或 `new`，接口字段叫 `known`；`char_status.can_write` 为 1 表示会写，接口字段叫 `written`。两项互不联动。界面上说“会读 / 已会读”“会写 / 已会写”，不要写“认识 / 已认识”。

## 生字表

- 教材必须是 2024 年修订版统编版语文，不要用旧版的生字表。
- `data/characters.json` 只是导入文件，程序只读数据库。数据库里没有课本数据时，第一次启动会自动导入；之后再改这个文件，必须调用 `POST /api/textbook/import`（或让用户在设置页点“重新导入生字表”），重启服务不会生效。
- 重新导入只更新册、单元、课文和每课的生字；家长在页面上改过的拼音、词语、例句会保留。文件里的词语、例句只补到还没有内容（字段为 `[]`）的字上（`AddLessonChars` 里两条 `UPDATE ... WHERE ... = '[]'`），因此下册新补写的例句能入库、不覆盖家长改过的。
- 多音字按课本读音写在 `pinyin` 里（如 地 dì、了 le、长 cháng、只 zhī、数 shǔ、得 děi）。词语必须按课本读音选用，每个词语里都要有这个字。
- 目前 `verified` 为 `false`，表示还没有对照纸质课本核对；下册认读字比来源标注的多 3 个，原因未查明。上下册例句都已写好（每字 2 句，共 690 字），但 `verified` 仍为 `false`，不要写成已对照课本核对。

## 界面约定

- 学字页一次只显示一张字卡，不放生字列表；生字列表在字库页。
- 字库页 (`CharLibraryView.vue`) 与任务配置页 (`TaskSetupView.vue`) 共用范围选择器 `components/ScopePicker.vue`：单列竖排树形，整册 / 单元（浅底+“单元”标，可折叠）/ 课文（缩进+左侧竖线），顶部搜索框按名称过滤（单元名命中带出全部课文，课文名命中带出所属单元，无结果显示提示）。选中态统一规范成“整册 `all` 或课文 id 集合”（`scope.ts` 的 `normalizeScopes()` 把 `unit:N` 展开），所以勾单元=加入其全部课文、取消一课=单元半选（`indeterminate`）且该课真被排除、整册与其他互斥。`scopeTree()` 提供层级数据、`scopeTitleOf()` 提供标题（正好一个单元时显示单元名）。`scopeCharsMulti()` 照旧合并去重（会写优先），空选集返回空列表。学字页下拉仍是扁平单选 `scopeOptions()`，不受影响；从学字页带过来的 `?scope=` 单值作为字库初始选中项；换课本时重置为整册。点字回学字页时按 `lessonOf()` 定位到所在课文。
- 字库筛选是三个独立开关：会读（全部/会/不会）、会写（全部/会/不会）、只看错题本，三者同时生效。用 `CharEntry.known` / `written` 和 `store.wrongChars` 判断，不要改成原来的一维单选按钮。
- 掌握状态的视觉约定（全站统一，细节见 `DESIGN_SYSTEM.md`）：`written`（会写）=**绿** `--green`、`known`（会读）=**蓝** `--read`（#2b6cb0）。状态只用标记点/按钮/徽章表示，**汉字本身一律默认文字色，不要染色**。状态点放在字格卡片上方外侧（`top: -5px`），会写绿点在右、会读蓝点在左并排，避免遮挡拼音。字库字格 `CharGrid.vue`、任务选字格 `TaskSetupView.vue`、字卡标记按钮 `CharCard.vue` 三处必须一致。任务页“选入任务”的状态用绿色边框 + 浅绿底 + 左上角 ✓，**不要用红色**，用户觉得红色像报错。图例和提示文案同步写“绿点会写、蓝点会读”。
- 限时学习任务：`/task` 配置 → `/task/run` 运行 → `/task/result` 结果，三个页面 + `taskSession.ts`。会话本身存 localStorage `jett.task`（刷新可恢复、可“再来一轮”）；结束时把执行情况上报 `task_runs` 存档，家长在“记录”页的“任务记录”标签里看汇总与逐字明细。任务里每张字卡仍走 `storeActions.recordStudy()` 写 `study_log`，与任务档案互不替代。`taskSession.start(chars, seconds, learnerId, shuffled)` 绑定孩子避免中途切换记错人；`finish(reason)` 的 reason 为 `completed`（到时间）或 `stopped`（手动结束），结果页据此上报 status。结果页用 `startedAt` 做 sessionKey 幂等上报，重复进入不多记。手动结束弹二次确认（`confirmExit`）。配置页记住时长/筛选/打乱偏好到 `jett.task.setup`（范围不持久化，换册失效），有随机抽 10/20、打乱顺序、时长与字数匹配提示；筛选变化重新全选时给提示。运行页当前字加载后预读下一个字。运行页的倒计时和每字停留只累计前台可见时间（`visibilityState === 'visible'`），切后台暂停；满 3 秒记一次学习、每 15 秒补记。配置页的自定义分钟数用 `type=number` + `v-model`，Vue 会把值转成 number，`effectiveMinutes` 里必须先 `String(...)` 再 trim，否则输入数字时 `.trim()` 会抛错整页崩溃。
- 学习记录页 `HistoryView.vue`：顶部“学习记录 / 任务记录”标签切换，任务记录用 `components/TaskHistoryPanel.vue`（累计次数/时长/平均完成度 + 任务列表 + 展开逐字明细）。学习记录支持按字搜索、7/30/全部天数过滤、同一天同一个字合并（累加时长与次数），并显示“连续学习天数”和会写绿点/会读蓝点（字本身不染色）。
- 任务三页的内容卡片不要贴边：`TaskSetupView.vue` 的两张 `.block` 卡片和 `TaskResultView.vue` 的 `.detail-card` 都带内边距（桌面 `18px 20px`，639px 以下 `14px`），卡片里的标题、筛选项、字格、逐字条不能紧贴卡片边框。`TaskRunView.vue` 顶部 `.run-bar` 有 4px 横向留白；字卡本身已有内边距，不动。这三个是长内容页，允许纵向滚动，只要无横向溢出即可（和满屏不滚动的学字页不同）。
- 学字页整页高度等于屏幕高度（`App.vue` 的 `.is-fit`），字卡高度也设为 100%，不要出现滚动条。字卡内部上下分布：顶部是拼音/出处，中间是一行 `1fr` 空白，底部是笔顺按钮、标记、词语、例句、翻页行。田字格按 `min(320px, 30dvh)`（手机 `min(240px, 30dvh)`）取上限，不再随剩余高度撑大。改了字卡布局后，至少在 1920×1080、1280×720、1366×657、1280×600、768×1024、390×844、360×740 下检查没有纵向和横向滚动条，且底部内容贴住字卡下缘。
- `CharCard.vue` 的笔顺图绝对定位在田字格里。hanzi-writer 每次绘制都会追加一张新图，所以 `mount()` 前必须先清空格子，否则改变窗口大小后字会溢出田字格。改动后要多次改变窗口大小，确认田字格始终是正方形。
- 笔顺动画用 `animateStroke()` 逐笔播放，每写完一笔显示一个编号（`.stroke-number` 覆盖层），播完后保留整套编号，换字、描红或重新挂载时清空。编号坐标来自笔顺 JSON 的 `medians`，用 `HanziWriter.getScalingTransform()` 换算，数据坐标的 y 轴朝上；数据基准是 x:0~1024、y:-124~900，中心 y 取 388。不要改后端数据格式。
- 拼音使用 `style.css` 里的 `--pinyin` 字体栈，不能换成 Georgia 等缺少带调字母的字体，否则第三声的声调符号会错位。
- 键盘 ← → 切换上一个、下一个；编辑面板打开时不切换；下拉框选完后要自动移开焦点，否则方向键会改下拉框的选项。
- 手机上学字时，左右滑动切换上一个、下一个（`StudyView.vue` 的 touch 事件，横向位移至少 50px 且大于纵向位移）；描红中、编辑中、手势起点在按钮/下拉框/田字格上时不切换。`CharCard.vue` 通过 `tracing` 事件通知外层。
- 手机上学字时导航和选择区默认收起，顶部只留一个“菜单”按钮；开关状态在 `frontend/src/ui.ts` 里共用，点导航、改范围或点空白处自动收起。
- 拼音默认不显示，点“显示拼音”切换；开关存在 localStorage 的 `jett.showPinyin` 里，同一页面换字卡后仍然保留。标题行的喇叭按钮朗读这个字的读音；不要恢复已经删掉的“读一读”按钮。
- 单元和课文信息（`.where`）是字卡网格里固定独立的一行，所有屏幕宽度下都不能和拼音、 badges 挤在同一行。
- 字卡上有三个标记按钮：会读（蓝色 `--read`）、会写（绿色 `--green`）、加入错题本（琥珀 `--amber`），与字库/任务的状态点同一套语义（早期写反过，已统一）；手机上字号缩小也能放得下。会读和会写互不联动，取消会写不会取消会读。错题本按钮激活时显示“错题 N/3”，避免手机上文字过长。
- 切换生字（滑动、键盘、按钮）用 Vue `Transition` 做约 250~270ms 的交叉滑动：旧卡滑出的同时新卡从另一侧滑入，不再是 out-in 的先后动画。字卡绝对定位在 `.study-stage` 里，跟手靠直接改 CSS 变量 `--drag-x`（拖动时 `.is-dragging` 关掉过渡），松手过阈值时把 `--leave-from` 写成当前偏移、旧卡接着滑出；不够 50px 则平滑弹回。`study-stage` 禁止横向滚动，`prefers-reduced-motion` 下关闭动画。移动端验证要覆盖拖动中间帧和松手后的两张卡。
- 手机菜单里还有“编辑这个字”和“隐藏/显示翻页”。字卡标题行的“编辑”按钮在 639px 以下隐藏，编辑统一从菜单进入。翻页显隐存在 localStorage 的 `jett.pagerVisible`（默认显示）；隐藏的只是按钮，滑动和键盘切换仍然有效，随机学习的“重新打乱”按钮仍在菜单里。
- 字卡数据预读：`StudyView.vue` 在当前字加载完后，用 `requestIdleCallback` 预读当前学习序列里的上一个和下一个字。`store.ts` 里按 `learnerId:char` 缓存字详情（最近使用，上限 60 个），`strokeCache.ts` 缓存笔顺 JSON，`CharCard.vue` 和 `QuizStroke.vue` 共用。翻页命中缓存直接显示，不进入加载态；预读失败静默忽略。
- 缓存一致性：切换孩子或重新导入教材要清空缓存（`loadLearnerData()` / `clearStrokeCache()`）；会读、会写、错题本、学习次数和编辑保存后要同步更新对应字的缓存（`updateCachedDetail()` / `patchChar()`）。改缓存逻辑后要验证翻走再翻回显示的是最新状态。
- 错题本打印：`WrongBookView.vue` 头部有“打印练习纸”按钮进 `/wrongbook/print`（`WrongPrintView.vue`），只读当前孩子的错题、按最早所在课文分组。练字纸每字一行：拼音 + 田字格描红格（浅灰楷体范字 `.is-faint`）+ 3 个临摹空格（可切 2/3/4）+ 2 条填写线；田字格是 CSS 画的赭红实线外框 + 淡红十字中线。屏幕上是白纸预览，打印用 `@media print` 隐藏 `.no-print`（工具栏）和 `App.vue` 的 `.app-bar`，A4 `14mm` 页边距、按行 `break-inside: avoid`。田字格描红不依赖 hanzi-writer，是静态范字，别混用笔顺动画的逻辑。

## 验证改动

- 没有测试框架，用无头浏览器实际操作一遍：`puppeteer-core` 驱动本机 Edge（`C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe`）。
- 检查各页面没有控制台错误、没有横向溢出；学字页还要检查内容区没有滚动条。
- 界面改动要截图看一眼，不要只看数字。

## 和用户协作

- 用户要求先给出计划，等确认后再写代码。
- 用简体中文回复。界面文字面向孩子和家长，用简短、口语化的说法。
- 做完后说明做了什么、验证了哪些、哪些没有验证，以及自己做的选择。

## 还没做的

对照纸质课本核对生字表、Windows 防火墙规则（其他设备能否通过局域网访问还没有验证）。
