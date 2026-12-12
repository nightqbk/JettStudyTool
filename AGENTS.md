# AGENTS.md

给 AI 助手看的项目说明。面向读者的介绍和操作步骤见 `README.md`。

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
  main.ts                       路由：/ 学字、/chars 字库、/quiz 测验、/wrongbook 错题本、/history 记录、/settings 设置
  store.ts、api.ts、types.ts    状态、接口调用、类型
  components/CharCard.vue       字卡（布局最复杂，见下文）
  components/CharEditor.vue     编辑拼音、词语、例句
  components/CharGrid.vue       字库和测验里的字块
  components/QuizStroke.vue     测验里的描红题
  scope.ts                      学习范围（整册、单元、课文）和字所在的课文
  quiz.ts、pinyin.ts、speech.ts、time.ts
  views/                        各页面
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
| `PUT /api/learners/{id}/chars/{char}` | 标记是否认识（`{ known }`） |
| `PUT /api/learners/{id}/study` | 上报一次学习（开始时间、停留秒数） |
| `GET /api/learners/{id}/study-logs` | 最近 500 条学习记录 |
| `POST /api/learners/{id}/answers` | 测验作答，答错进错题本 |
| `PUT/DELETE /api/learners/{id}/wrongbook/{char}`、`GET /api/wrongbook` | 错题本 |
| `POST /api/textbook/import` | 重新导入生字表 |
| `GET /api/hanzi/{char}.json`、`GET /api/meta`、`GET /api/network` | 笔顺数据、导入信息、局域网地址 |

## 数据库

`data/app.db` 里的表：`books`、`lessons`、`lesson_chars`（`level` 为 `write` 会写或 `recognize` 认读）、`chars`、`learners`、`char_status`、`study_log`、`wrong_book`、`meta`。

- **这是用户的真实数据**，里面有孩子的学习记录。改表结构前先备份到系统临时目录；测试时新建一个临时孩子档案，测完删除，不要动用户自己的档案。
- 表结构在 `Data/AppDb.cs` 里。新增列用 `AddColumnIfMissing`，让旧数据库启动时自动补列。
- `study_log` 的开始时间存 UTC（ISO 8601），显示时在前端转成本地时间（`frontend/src/time.ts`）。
- `char_status.status` 的值是 `learned`（认识）或 `new`，接口字段叫 `known`。界面上统一说“认识 / 已认识”，不要写“已学会”。

## 生字表

- 教材必须是 2024 年修订版统编版语文，不要用旧版的生字表。
- `data/characters.json` 只是导入文件，程序只读数据库。数据库里没有课本数据时，第一次启动会自动导入；之后再改这个文件，必须调用 `POST /api/textbook/import`（或让用户在设置页点“重新导入生字表”），重启服务不会生效。
- 重新导入只更新册、单元、课文和每课的生字；家长在页面上改过的拼音、词语、例句会保留，文件里的词语只补到还没有词语的字上。
- 多音字按课本读音写在 `pinyin` 里（如 地 dì、了 le、长 cháng、只 zhī、数 shǔ、得 děi）。词语必须按课本读音选用，每个词语里都要有这个字。
- 目前 `verified` 为 `false`，表示还没有对照纸质课本核对；下册认读字比来源标注的多 3 个，原因未查明；例句只写了上册。这些不要在代码或文档里写成已经完成。

## 界面约定

- 学字页一次只显示一张字卡，不放生字列表；生字列表在字库页。
- 学字页整页高度等于屏幕高度（`App.vue` 的 `.is-fit`），字卡占满剩余空间，不要出现滚动条。田字格的大小随剩余高度变化。改了字卡布局后，至少在 1280×720、1366×657、1280×600、768×1024、390×844、360×740 下检查没有纵向和横向滚动条。
- `CharCard.vue` 的笔顺图绝对定位在田字格里。hanzi-writer 每次绘制都会追加一张新图，所以 `mount()` 前必须先清空格子，否则改变窗口大小后字会溢出田字格。改动后要多次改变窗口大小，确认田字格始终是正方形。
- 拼音使用 `style.css` 里的 `--pinyin` 字体栈，不能换成 Georgia 等缺少带调字母的字体，否则第三声的声调符号会错位。
- 键盘 ← → 切换上一个、下一个；编辑面板打开时不切换；下拉框选完后要自动移开焦点，否则方向键会改下拉框的选项。
- 学习次数：在一张字卡上停留满 3 秒记一次，切到后台的时间不算。

## 验证改动

- 没有测试框架，用无头浏览器实际操作一遍：`puppeteer-core` 驱动本机 Edge（`C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe`）。
- 检查各页面没有控制台错误、没有横向溢出；学字页还要检查内容区没有滚动条。
- 界面改动要截图看一眼，不要只看数字。

## 和用户协作

- 用户要求先给出计划，等确认后再写代码。
- 用简体中文回复。界面文字面向孩子和家长，用简短、口语化的说法。
- 做完后说明做了什么、验证了哪些、哪些没有验证，以及自己做的选择。

## 还没做的

对照纸质课本核对生字表、下册例句、错题本打印、Windows 防火墙规则（其他设备能否通过局域网访问还没有验证）。
