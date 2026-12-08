# 知旅

旅行方案智能规划 · 行程管理 · 出行助手。

输入目的地、日期、同行人与预算，生成一份可编辑的逐日行程；支持对话式规划、攻略导入、同行人协作与 AI 调整。
配套运营后台，用于维护城市与点位内容、标签规则和场景贴士。

## 界面预览

**C 端**（首页 / 行程详情 / 景点详情）

<p align="center">
  <img src="docs/images/c-home.png" width="240" alt="C 端首页：一句话或表单开始规划，下方列出我的行程">
  <img src="docs/images/c-trip-detail.png" width="240" alt="行程详情：逐日时间轴、预算与四类目、行前准备清单">
  <img src="docs/images/c-poi-detail.png" width="240" alt="景点详情：实时高德图片、AI 生成并经审核上线的介绍">
</p>

**运营后台**（内容库 / 介绍审核 / 外链管理）

<p align="center">
  <img src="docs/images/admin-content.png" width="620" alt="内容库：点位列表带介绍列与介绍状态筛选">
  <img src="docs/images/admin-intro-review.png" width="260" alt="介绍审核：待审草稿可改写，通过后立即上线">
</p>

<p align="center">
  <img src="docs/images/admin-links.png" width="620" alt="外链管理：一键补全高德地点页外链并检测有效性">
</p>

> 截图取自本地开发环境（演示数据），脚本：[`scripts/dev/screenshots.cjs`](scripts/dev/screenshots.cjs)（需先 `scripts\dev.ps1` 起服务）。景点图片由高德地点页实时提供，只做展示，不下载、不缓存。

## 功能

- **规划**：表单 / 对话 / 攻略导入三种入口，异步生成任务；对话由大模型理解自然语言，条件齐了直接生成
- **行程**：逐日时间轴、节点替换删除、预算校验、AI 改一改（提案确认后才落库）
- **地图与导航**：方案页可展开的全程点位地图（只标点、不画路线），节点详情一键唤起高德导航；地图仅供查看，不参与生成规则
- **协作**：邀请码加入、成员管理、所有者转让
- **辅助**：城市天气（当前 + 7 天预报）、行前准备清单、场景贴士、最近删除恢复、打印版面
- **内容**：城市与点位库、标签与理由规则、外链检测、运营看板
- **图文**：景点详情页、行程时间轴、城市列表实时展示高德地点图片（不落库、不缓存，单次最多 6 张）；介绍由大模型生成、后台人工审核后上线

## 技术栈

| 层 | 选型 |
|---|---|
| 后端 | Node.js 20/22 · NestJS 10 · TypeScript（strict） |
| 数据 | PostgreSQL 16 · Redis 7（缓存 + BullMQ）· MinIO |
| 前端 | Vue 3 · Vite · C 端 Vant ／ 后台 Element Plus |
| AI | DeepSeek（对话理解、攻略抽取、行程调整提案、景点介绍生成） |
| 外部服务 | 高德（地理编码 / 路径 / POI 图片与地点页外链）、Open-Meteo（天气，无需 Key） |
| 部署 | Docker Compose · nginx 统一入口 |

## 目录结构

```
zhilv/
├── apps/
│   ├── server/          # NestJS 后端（api + worker）
│   ├── web/             # C 端移动 Web
│   └── admin/           # 运营后台
├── packages/
│   ├── contracts/       # 三端共享：类型、zod 校验、错误码
│   ├── api-client/      # 统一请求封装
│   └── ui/              # 设计令牌
├── infra/docker/        # compose、应用镜像、nginx 配置
├── scripts/             # 起停脚本、SQL 迁移、冒烟测试
├── docs/                # 需求、设计、规范
└── prototype/           # 交互原型
```

## 环境要求

- Node.js 20–22
- pnpm 9
- Docker Desktop

## 快速开始

```powershell
# 1. 安装依赖，生成环境变量（含必填的加密密钥）
pnpm install
powershell -ExecutionPolicy Bypass -File scripts\gen-env.ps1

# 2. 启动基础设施（PostgreSQL / Redis / MinIO），并自动执行数据库迁移
powershell -ExecutionPolicy Bypass -File scripts\deploy.ps1

# 3. 启动应用（api / worker / web / admin）
powershell -ExecutionPolicy Bypass -File scripts\dev.ps1
```

| 入口 | 地址 |
|---|---|
| C 端 | http://localhost:5173 |
| 运营后台 | http://localhost:5174 |
| API | http://localhost:3000/api/v1/health |

开发环境默认账号：

- C 端：手机号 `13600002002`，验证码 `123456`
- 后台：`admin / admin12345`（超管）、`editor / admin12345`（无看板权限）

停止：`scripts\dev.ps1 -Stop`、`scripts\deploy.ps1 -Down`

## 容器部署

```powershell
powershell -ExecutionPolicy Bypass -File scripts\deploy.ps1 -App
# 改代码后重建镜像：加 -Build
```

| 入口 | 地址 |
|---|---|
| C 端 | http://localhost:8080 |
| 运营后台 | http://localhost:8080/admin/ |
| API | http://localhost:8080/api/v1/health |

前端与接口同源，无需配置跨域。

## 服务器部署（Linux 云主机）

```bash
# 首次或更新后：拉代码 → 构建镜像 → 迁移 → 空库时灌种子
bash scripts/deploy-server.sh

# 小内存机器（构建吃内存）：本机构建后 docker save 上传，服务器上 docker load，再
bash scripts/deploy-server.sh --no-build

bash scripts/deploy-server.sh --status   # 看状态
bash scripts/deploy-server.sh --stop     # 停应用容器（保留数据）
```

默认落在 `/opt/zhilv`，对外端口 `WEB_PORT`（默认 80），nginx 同时托管 C 端、`/admin/` 与 `/api/`。

**方案页地图需要高德 Web 端(JS API) Key**，它是构建期注入的：

```bash
export VITE_AMAP_JS_KEY=<你的 Web端(JS API) Key>   # 写进 infra/docker/.env 的同名变量
bash scripts/deploy-server.sh                      # 会重建 web 镜像
```

Key 为空也能跑，只是地图卡降级为「地图暂不可用」。另外要到高德控制台把**实际访问的域名**加入该 Key 的安全域名，
否则任何拿到 Key 的人都能用你的配额。

> 演示脚本默认 `APP_ENV=development`、固定验证码 `123456`，**任何知道地址的人都能登录任意手机号**；
> 演示结束请 `--stop`，或改为 `APP_ENV=production` 并接入真实短信。

## 常用命令

```powershell
pnpm test                    # 单元测试（Vitest，160 项）
pnpm test:smoke              # 关键路径冒烟（需服务已启动）

cd apps\server
npm run db:migrate           # 执行数据库迁移
npm run db:status            # 查看迁移状态
```

结构变更请新增 `scripts/sql/migrations/000X_xxx.sql`，不要直接改 `schema.sql`（它只是快照）。

> 改了后端逻辑请**同时重启 api 与 worker**：两者是独立进程，只更新 api 时新任务会被旧 worker 取走并丢弃（例如「AI 补全介绍」会一直停在排队中）。容器部署时 `docker compose ... up -d --build api worker`。

## 配置说明

真实配置只放本地 `.env`，已被 `.gitignore` 排除；仓库里只提交 `*.env.example`。

- `scripts\gen-env.ps1` 会创建 `.env` 并生成加密密钥；已存在的 `.env` 不会被覆盖
- `PHONE_ENC_KEY` / `PHONE_HMAC_KEY` 一经使用**不可更换**：换掉会导致手机号解不开或查不到账号
- `DEEPSEEK_API_KEY` 留空时对话回落到规则解析、AI 改一改与景点介绍生成不可用，主流程仍可走完
- `AMAP_KEY` 是**高德 Web 服务** Key：留空时坐标补全、路径耗时校正、外链补全降级，景点详情页与行程时间轴都退化为自有封面/占位
- `VITE_AMAP_JS_KEY` 是**高德 Web 端(JS API)** Key（另一个 Key）：只用于方案页地图卡，构建期注入前端；留空则地图卡显示「地图暂不可用」，其余功能不受影响
- 图片取图有独立开关与限速：`AMAP_PHOTO_ENABLED`（false 可整体关停）、`AMAP_PHOTO_QPS`（默认 3）、`AMAP_PHOTO_TIMEOUT_MS`（默认 1200）；行程时间轴按天、城市列表按页各取 1 批（单次上限 6 个），批量场景命中限速会排队等待而不是少图
- `AMAP_PHOTO_LIST_ENABLED`（默认 true）单独控制「城市列表 / 行程时间轴」的批量封面：置 false 时两者只显示占位，详情页图集不受影响，适合高德配额告警时快速止损
- 天气不需要 Key（Open-Meteo 免费接口）
- `AUTH_TEST_CODE_MODE` 仅在开发环境可用；`NODE_ENV=production` 时服务端会拒绝启动

## 文档

| 文档 | 内容 |
|---|---|
| [`docs/design/`](docs/design/) | 需求、架构、数据库、接口、评审记录 |
| [`docs/design/09.导航能力设计.md`](docs/design/09.导航能力设计.md) | 方案页地图卡与节点导航（设计 + 实施记录 + 未验证项） |
| [`docs/design/08.景点图文补全设计.md`](docs/design/08.景点图文补全设计.md) | 详情页图片、介绍生成与审核、时间轴封面取图口径 |
| [`docs/rules/`](docs/rules/) | 编码、数据库、API 规范 |
| [`prototype/`](prototype/) | C 端交互原型 |

## 第三方数据

| 来源 | 用途 | 说明 |
|---|---|---|
| 高德开放平台 | 地理编码、路径耗时校正、内容字段补全、地点页外链、详情页与时间轴图片、方案页地图与导航跳转 | 地址与营业时间仅作参考展示；名称、评分、评价不落库，外部链接只做跳转。图片每次实时获取、**不落库不缓存**，失败时降级为自有封面或占位。地图由高德 JS API 渲染，导航只是跳转 `uri.amap.com`，知旅不采集用户定位 |
| Open-Meteo | 城市天气与 7 天预报 | 免费接口，无需 Key；按城市坐标查询，结果缓存 30 分钟 |
| DeepSeek | 对话理解、攻略抽取、行程调整提案、景点介绍生成 | 只做语义理解与结构化输出，点位与时间仍由本地生成器决定；介绍只使用自有库字段生成，经人工审核后上线 |

正式上线前应把内容字段替换为自有采编或已授权来源。图片来源见 `apps/web/public/poi/CREDITS.md`。

> 高德数据的使用边界写在 [`docs/design/08.景点图文补全设计.md`](docs/design/08.景点图文补全设计.md) §3.1：按《高德地图开放平台服务协议》3.5，图片只能即时展示、不得存储或转存；对外商业运营前需确认技术服务许可（协议 3.2）。

## 许可证

[MIT](LICENSE) © 2026 Flipped
