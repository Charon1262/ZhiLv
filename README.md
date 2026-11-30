# 知旅

旅行方案智能规划 · 行程管理 · 出行助手。

输入目的地、日期、同行人与预算，生成一份可编辑的逐日行程；支持对话式规划、攻略导入、同行人协作、
AI 调整与打印。配套一个运营后台，用于维护内容库、标签规则与场景贴士。

设计文档见 [`docs/`](docs/)，交互原型见 [`prototype/`](prototype/)。

## 技术栈

| 层 | 选型 |
|---|---|
| 后端 | Node.js 20/22 · NestJS 10 · TypeScript（strict）· 模块化单体 + 独立 worker |
| 数据 | PostgreSQL 16（无物理外键，逻辑关联）· Redis 7（缓存 + BullMQ 队列）· MinIO（对象存储） |
| 前端 | Vue 3 · Vite · C 端 Vant ／ 后台 Element Plus |
| 共享 | pnpm workspace：`contracts`（zod 契约）· `api-client` · `ui`（设计令牌） |
| 测试 | Vitest（单元）· 自建冒烟脚本（关键路径） |
| 部署 | Docker Compose：基础设施 + api/worker/nginx |

## 功能概览

- **规划**：表单 / 对话 / 攻略导入三种入口，异步生成任务（`202 + taskId` + 轮询）
- **行程**：逐日时间轴、节点替换与删除、预算校验、AI 改一改（提案需确认才落库）
- **协作**：邀请码加入、成员管理、所有者转让
- **辅助**：行前准备清单、场景贴士、最近删除恢复、打印版面
- **内容**：城市 / 景点 / 餐饮 / 住宿库、标签与理由规则、外链检测、后台数据看板

## 目录结构

```
zhilv/
├── apps/
│   ├── server/          # NestJS 模块化单体（api）+ 独立 worker 入口
│   ├── web/             # C 端移动 Web（Vue 3 + Vite + Vant）
│   └── admin/           # 运营后台（Vue 3 + Vite + Element Plus）
├── packages/
│   ├── contracts/       # 三端共享：枚举、领域类型、zod 校验、错误码
│   ├── api-client/      # 统一请求封装（解包、错误码、token）
│   └── ui/              # 设计令牌（CSS 变量）与共用常量
├── infra/docker/        # compose（PG / Redis / MinIO）+ 应用镜像与 nginx
├── scripts/
│   ├── deploy.ps1       # 一键起停基础设施（-App 连应用容器一起）
│   ├── dev.ps1          # 本地开发进程管理（watch 模式）
│   └── sql/
│       ├── migrations/  # 版本化迁移（唯一可执行入口）
│       └── schema.sql   # 结构快照，仅供查阅
├── docs/                # 需求、设计、规范
└── prototype/           # 交互原型
```

## 环境要求

- Node.js 20–22（`.nvmrc` 指定 22）
- pnpm 9
- Docker Desktop（本地基础设施）

## 启动步骤

```powershell
# 0. 安装依赖并准备环境变量（首次）
pnpm install
Copy-Item apps\server\.env.example apps\server\.env
Copy-Item infra\docker\.env.example infra\docker\.env
# 按需填写 apps\server\.env 中的密钥，详见「环境变量与密钥」一节

# 1. 基础设施（PostgreSQL / Redis / MinIO）
powershell -ExecutionPolicy Bypass -File scripts\deploy.ps1

# 2. 应用进程（api / worker / web / admin 一次起齐）
powershell -ExecutionPolicy Bypass -File scripts\dev.ps1

# 查看状态 / 全部停止
powershell -ExecutionPolicy Bypass -File scripts\dev.ps1 -Status
powershell -ExecutionPolicy Bypass -File scripts\dev.ps1 -Stop
```

`deploy.ps1` 会在容器健康后自动执行数据库迁移，无需手工建表。

首次运行或改动 `packages/contracts` 后，需要先构建契约包：

```powershell
pnpm build:packages
```

也可以单独启动某个应用：

```powershell
pnpm dev:server     # http://localhost:3000/api/v1/health
pnpm dev:worker     # 独立 worker 进程
pnpm dev:web        # http://localhost:5173
pnpm dev:admin      # http://localhost:5174
```

> 用 `http://localhost:5173` 访问，不要用 `127.0.0.1`（Vite 只监听 IPv6 回环）。
> 进程日志写在 `.logs\`（api / worker / web / admin 各一份）。

## 端口

| 服务 | 端口 |
|---|---|
| API | 3000 |
| C 端 Web | 5173 |
| 运营后台 | 5174 |
| PostgreSQL | 5432 |
| Redis | 6379 |
| MinIO API / 控制台 | 9000 / 9001 |

## 常用脚本

| 命令 | 说明 |
|---|---|
| `pnpm build` | 构建 contracts 与三个应用 |
| `pnpm typecheck` | 全仓类型检查 |
| `pnpm --filter @zhilv/server build` | 只构建后端 |
| `pnpm --filter @zhilv/web dev` | 只启动 C 端 |

## 工程约定

1. **响应结构统一**：`{ code, message, data, traceId }`，`code = 0` 才算成功（见 `04.API接口设计.md` §1.3）。
2. **错误码分区**：通用 10xxx、账号 11xxx、行程 12xxx、旅行服务 13xxx、内容 14xxx、治理 15xxx，定义在 `packages/contracts/src/errors.ts`。
3. **枚举与数据库 CHECK 对齐**：`packages/contracts/src/enums.ts` 的取值必须与 `03.数据库设计.md` 一致。
4. **契约单一来源**：类型定义只放 `packages/contracts`，三个应用都从这里引，不各自复制。
5. **参数校验**：控制器入口用 zod 校验，不引入 class-validator（避免同一规则两套实现）。
6. **模块边界**：`apps/server/src/modules/` 按 5 域划分，跨域只能调用对方 service，不直接查对方的表。

## 环境变量与密钥

真实值只放本地 `.env`，**已被 `.gitignore` 排除**；仓库里只提交 `*.env.example` 占位文件。

| 文件 | 说明 |
|---|---|
| `apps/server/.env` | 后端运行时配置（连接串、加密密钥、第三方 Key），不入库 |
| `infra/docker/.env` | 基础设施密码（PG / Redis / MinIO），不入库 |
| `*.env.example` | 上述两者的模板，入库 |

首次拉取后：

```powershell
Copy-Item apps\server\.env.example apps\server\.env
Copy-Item infra\docker\.env.example infra\docker\.env
# 生成手机号加密密钥
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

注意事项：

1. `PHONE_ENC_KEY` / `PHONE_HMAC_KEY` 必须自己生成并妥善保管——换掉会导致已加密的手机号无法解密。
2. `AUTH_TEST_CODE_MODE=true` 仅限开发；`NODE_ENV=production` 时服务端会**拒绝启动**（防止固定验证码登录任意手机号）。
3. `AMAP_KEY` / `DEEPSEEK_API_KEY` 留空则对应能力降级，不影响主流程。
4. 上线前请轮换所有示例密码，并确保 `.env` 从未进入 Git 历史。

## 文档索引

| 文档 | 内容 |
|---|---|
| [`docs/design/01.功能模块梳理.md`](docs/design/01.功能模块梳理.md) | 模块划分、业务规则、流程 |
| [`docs/design/02.整体架构设计.md`](docs/design/02.整体架构设计.md) | 技术选型、分层、部署形态 |
| [`docs/design/03.数据库设计.md`](docs/design/03.数据库设计.md) | 表结构、约束、索引 |
| [`docs/design/04.API接口设计.md`](docs/design/04.API接口设计.md) | 接口契约、错误码、时序 |
| [`docs/design/05.设计方案评审结果.md`](docs/design/05.设计方案评审结果.md) | 设计评审记录（历史） |
| [`docs/rules/`](docs/rules/) | 编码、数据库、API 规范 |
| [`prototype/`](prototype/) | C 端交互原型（页面结构与交互以它为准） |

## 当前进度

**M01 账号与身份（已完成）**

| 接口 | 说明 |
|---|---|
| `POST /api/v1/auth/code` | 发送验证码（当前返回固定测试码） |
| `POST /api/v1/auth/login` | 手机号 + 验证码登录，首次自动建号 |
| `GET /api/v1/auth/session` | 当前登录态 |
| `POST /api/v1/auth/logout` | 退出登录（删除服务端会话） |
| `GET /api/v1/agreements/current` | 当前协议版本 |
| `POST /api/v1/agreements/accept` | 协议重新确认 |

本地登录方式：任意合法手机号 + 验证码 **123456**（页面会直接提示该测试码）。

安全相关实现：

- 手机号 AES-256-GCM 加密存 `phone_cipher`，HMAC-SHA256 存 `phone_hash`，明文不落库；
- 会话存 Redis（`zhilv:sess:<token>`），登出/停用即时失效；
- 验证码接口按手机号限流（默认 5 次/分钟）；
- 生产环境启用测试码会直接启动失败。

**M02 个人中心（已完成）**

| 接口 | 说明 |
|---|---|
| `GET /api/v1/me` | 我的资料 |
| `PATCH /api/v1/me` | 改昵称 / 头像 |
| `POST /api/v1/me/phone/rebind` | 换绑手机号 |
| `GET/PUT /api/v1/me/preferences` | 偏好预设（整份替换） |
| `POST /api/v1/me/deactivate` | 申请注销，进入 7 天冷静期 |
| `POST /api/v1/me/deactivate/cancel` | 冷静期内撤销注销 |

注销到期由 worker 每小时清理并匿名化账号（手机号置空、昵称改为「已注销用户」，行保留以支撑协作场景）。

**M03 首页聚合（已完成）**

| 接口 | 说明 |
|---|---|
| `GET /api/v1/home` | 热门目的地、我的行程摘要、上次规划条件、出行贴士；未登录可访问 |

聚合逻辑由 `HomeModule` 组合内容 / 规划 / 旅行服务三个域的 service，自身不建表、不直接查库。

演示数据：`scripts/sql/seed-demo.sql`（长三角 4 城 + 12 条内容 + 3 条贴士，可重复执行）。

**M04 条件输入（已完成）**

| 接口 | 说明 |
|---|---|
| `GET /api/v1/plan/options` | 可选城市、四域标签、规划上限 |

表单页 `/plan`：城市多选（≤5）、日期区间与天数、同行人、预算、偏好；本地草稿防刷新丢失，登录用户自动带入 M02 的偏好模板。

**M07 生成 / M08 行程展示（已完成）**

| 接口 | 说明 |
|---|---|
| `POST /api/v1/trips/generate` | 提交生成，返回 `taskId`（异步） |
| `GET /api/v1/tasks/{id}` | 轮询任务进度与结果 |
| `GET /api/v1/trips` | 我的行程列表 |
| `GET /api/v1/trips/{id}` | 行程详情：时间轴、预算、约束报告 |

生成器为规则实现（不依赖大模型）：城市按天数分配 → 每天固定节奏排点（上午景点 / 午餐 / 下午景点 / 晚餐 / 住宿）→ 预算校验与降档（住宿 → 景点 → 餐标）→ 约束报告；仍超预算时标出缺口但生成成功（BR-03）。

**M08 行程编辑（已完成）**

| 接口 | 说明 |
|---|---|
| `POST /api/v1/trips/{id}/confirm` | 草稿转正式（之后才允许邀请） |
| `PATCH /api/v1/trips/{id}` | 改标题 |
| `DELETE /api/v1/trips/{id}` | 软删除（30 天后清理） |
| `POST /api/v1/trips/{id}/copy` | 复制为新行程（不带成员） |
| `GET /api/v1/trips/{id}/changes` | 变更记录 |
| `PATCH /api/v1/trips/{id}/nodes/{nodeId}` | 改时间 / 时长 / 金额 |
| `DELETE /api/v1/trips/{id}/nodes/{nodeId}` | 删除节点 |
| `GET /api/v1/trips/{id}/nodes/{nodeId}/candidates` | 换一个的候选（排除已用点位） |
| `POST /api/v1/trips/{id}/nodes/{nodeId}/replace` | 应用替换 |
| `POST /api/v1/trips/{id}/validate` | 预算与时间冲突校验 |

编辑规则：每次修改写 `trip_change_log`（BR-19）；导致超预算时返回 409 + `12003` 且不落库，需显式 `allowOverBudget` 才生效（BR-13）。

**M05 对话式规划 / M06 攻略导入（已完成）**

| 接口 | 说明 |
|---|---|
| `POST /api/v1/chat/sessions` | 新建对话，返回开场白 |
| `POST /api/v1/chat/sessions/{id}/messages` | 发消息，返回解析结果与追问 |
| `POST /api/v1/chat/sessions/{id}/confirm` | 确认条件（确认后才可生成，BR-15） |
| `GET /api/v1/chat/sessions/{id}` | 回看会话 |
| `POST /api/v1/guide-imports` | 解析攻略文本（不保存原文，BR-16） |
| `POST /api/v1/guide-imports/{id}/confirm` | 确认点位，返回条件草稿 |

解析器通过 `CONDITION_PARSER` 注入，当前为**规则版**（城市名匹配、中文数字、相对日期、"2大1小"、动词+点位名匹配）。大模型接入时新增 `LlmConditionParser` 并在 `ChatModule` 替换 provider，业务层不用改。

前端：`/plan/chat` 对话页、`/plan/import` 导入页；确认后条件写入本地草稿并回到 `/plan` 微调后生成。

**M15 标签与推荐理由（已完成核心部分）**

- 四域标签已挂到内容（`poi_tag`，84 条），`reason_rule` 提供 10 条「标签组合 → 固定短句」规则
- 生成器按 **必去 > 兴趣 > 人群 > 节奏** 打分选点，同一城市不同偏好会排出不同行程
- 推荐理由只在「点位标签 ∩ 本次偏好」范围内匹配规则；无交集时只给中性描述，避免「情侣行程写亲子友好」
- 攻略导入确认的 `mustVisit` 点位会被优先安排

后台的标签 CRUD（`/api/admin/v1/tags` 等）依赖 M18 的后台账号与权限体系，暂未开放。

**M10 协作（已完成）**

| 接口 | 说明 |
|---|---|
| `GET /api/v1/trips/{id}/members` | 成员列表 |
| `POST /api/v1/trips/{id}/invitations` | 生成/重置邀请码 |
| `GET /api/v1/trips/{id}/invitations` | 当前有效邀请码 |
| `DELETE /api/v1/trips/{id}/members/{userId}` | 移除成员 |
| `POST /api/v1/trips/{id}/transfer` | 转交归属 |
| `POST /api/v1/invitations/preview` | 邀请码预览（不含行程内容） |
| `POST /api/v1/invitations/accept` | 加入行程 |

规则：BR-08 最多 6 人（含创建者）、邀请码 7 天有效、重置即作废旧码；BR-18 草稿不可邀请；BR-20 转交后原创建者变为成员。邀请码走请求体，不进 URL 与日志。

**BR-20 无主行程处理（已完成）**

账号注销到期清理时，按顺序处理名下行程再匿名化：

1. 有成员（未移除）→ 自动转交给最早加入的成员，写 `owner_transfer` 变更记录
2. 无成员 → `status='archived'` 并写 `archive` 变更记录（只读，成员可复制为新行程）
3. 最后才匿名化账号，避免 `owner_id` 指向已注销账号

**M11 浏览与收藏 / M12 场景贴士（已完成）**

| 接口 | 说明 |
|---|---|
| `GET /api/v1/destinations` | 已开通城市（带内容数） |
| `GET /api/v1/destinations/{id}/pois` | 城市内容，可按类型筛选 |
| `GET /api/v1/pois/{id}` | 点位详情（标签、外链、贴士、收藏状态） |
| `GET /api/v1/tags` | 四域标签 |
| `GET /api/v1/favorites` | 我的收藏 |
| `POST /api/v1/favorites` | 收藏（重复收藏幂等） |
| `PATCH/DELETE /api/v1/favorites/{id}` | 改备注/分类、取消收藏 |
| `GET /api/v1/destinations/{id}/tips` | 城市贴士 |
| `GET /api/v1/trips/{id}/tips` | 行程内贴士（按城市与点位匹配） |
| `POST /api/v1/trips/{id}/tips/{tipId}/dismiss` | 关闭贴士（本人当天不重复） |

前端：`/destinations/:id` 城市内容页（筛选 + 收藏）、`/favorites` 收藏页、行程详情顶部贴士条。

**M13 导出 PDF（已移除）**

产品决定不做服务端 PDF 导出（2026-11-30）：容器内没有可用浏览器，且 C 端「打印」版面已覆盖同一需求。

同步删除的内容：

- 接口：`POST /trips/{id}/export`、`GET /trips/{id}/exports`、`GET /exports/{id}/download`
- 数据表：`export_record`（迁移 `0003_drop_export_record.sql`）
- 后台漏斗的「导出 / 导出率」指标
- worker 中的 `trip.export` 任务类型；`playwright-core` 降为 devDependency（仅截图脚本使用）

带走行程的替代路径：C 端行程详情「打印」，输出全部日程的 A4 版面。

**M18 最小后台鉴权（已完成）**

| 接口 | 说明 |
|---|---|
| `POST /api/admin/v1/auth/login` | 后台登录（scrypt 校验） |
| `GET /api/admin/v1/auth/session` | 当前后台身份与权限 |
| `POST /api/admin/v1/auth/logout` | 退出 |
| `GET /api/admin/v1/overview` | 概览，需 `dashboard.read` |

机制：17 个权限点 / 2 个角色（superadmin 全量、editor 仅内容）；密码以 `scrypt$salt$hash` 存储并用 `timingSafeEqual` 比对；后台会话独立前缀与 8 小时 TTL，与 C 端 token 互不通用。

开发账号：`admin / admin12345`（超管）、`editor / admin12345`（无看板权限）。种子见 `scripts/sql/seed-admin.sql`。

**M14 内容库 / M16 贴士 / M17 外链（已完成）**

| 模块 | 主要接口 |
|---|---|
| M14 内容库 | `GET/POST/PATCH admin/v1/destinations`、`GET admin/v1/pois`（分页筛选）、`GET admin/v1/pois/{id}`、`PATCH admin/v1/pois/{id}`、`PATCH admin/v1/pois/{id}/fields/{field}`、`POST admin/v1/pois/{id}/online\|offline`、`PUT admin/v1/pois/{id}/tags`、`GET/PATCH admin/v1/issues`、`POST admin/v1/sync`、`GET admin/v1/sync-batches` |
| M16 贴士 | `GET/POST admin/v1/tips`、`PATCH admin/v1/tips/{id}`、`PUT admin/v1/tips/{id}/targets`、`PUT admin/v1/tips/{id}/triggers` |
| M17 外链 | `GET/POST admin/v1/links`、`PATCH/DELETE admin/v1/links/{id}`、`POST admin/v1/links/check`、`GET admin/v1/links/stats` |

字段级校准（BR-05）：写入 `poi_field_source.manual_value` 并同步到 `poi` 当前列；撤销时回退 `source_value`；已校准字段在三方同步时被跳过。所有后台写操作记入 `audit_log`（BR-19）。

**M19 账号治理与日志 / M20 看板与埋点（已完成）**

| 接口 | 说明 |
|---|---|
| `GET admin/v1/users` | 游客账号列表（手机号在服务层解密后脱敏，明文不出进程） |
| `POST admin/v1/users/{id}/disable\|enable` | 停用/解封，停用即踢下线 |
| `GET admin/v1/audit-logs` | 操作日志，支持操作者/动作/结果/时间筛选与分页 |
| `GET admin/v1/dashboard?days=7` | 看板：概览、漏斗、输入方式、趋势、内容健康度 |

看板指标直接从业务表聚合（不依赖预计算），口径与 C 端一致：保存率 = 已确认行程 / 生成总数。

埋点：`analytics_event` 记录 `trip_generated`、`trip_saved`、`trip_exported`、`poi_favorited` 等事件，写入失败不影响主链路。

**M15 标签与理由后台（已完成）**

| 接口 | 说明 |
|---|---|
| `GET/POST admin/v1/tags`、`PATCH/DELETE admin/v1/tags/{id}` | 四域标签增改删，带引用计数 |
| `GET/POST admin/v1/reason-rules`、`PATCH/DELETE admin/v1/reason-rules/{id}` | 理由规则「标签组合 → 短句」维护 |
| `PUT admin/v1/pois/{id}/tags` | 单个内容打标（M14 内） |

联动规则：标签改名会同步更新理由规则里的组合；删除未引用标签时，规则中被清空的组合会被自动删除；被内容引用的标签拒绝删除（409）。

**M09 AI 调整提案（代码就绪）**

| 接口 | 说明 |
|---|---|
| `POST /api/v1/trips/{id}/proposals` | 用一句话描述调整，生成提案 |
| `GET /api/v1/proposals/{id}` | 查看提案 |
| `POST /api/v1/proposals/{id}/apply` | 接受并执行 |
| `POST /api/v1/proposals/{id}/reject` | 放弃 |

实现要点：

- 模型（DeepSeek，OpenAI 兼容协议）**只产出变更清单**（换点位 / 平移时间 / 删节点），由服务端校验 nodeId 归属、poiId 是否在候选内、城市与类型是否匹配后确定性执行，模型不能直接改数据。
- 提案先落 `trip_proposal`，用户点「应用」才写入行程，并记 `ai_proposal` 变更记录。
- 未配置 `DEEPSEEK_API_KEY` 时接口返回 503「AI 服务未配置」，不伪造结果。

配置：`apps/server/.env` 中填 `DEEPSEEK_API_KEY=sk-...`（该文件已被 git 忽略），重启 API 生效。

已用真实 DeepSeek 调用验证：换点位、平移时间、住宿降档、费用预估（误差 0）、提案刷新恢复、重复应用拒绝（409）。

已知边界：模型偶尔返回空变更（例如要求换住宿但候选里没有同类型替代），此时接口返回 409「AI 没有给出可执行的调整」，属预期行为。

未实现：无。
## 宽屏适配

C 端以移动端为主（PRD 第 7 章），桌面打开时按两档响应：

| 视口 | 内容栏 | 布局 |
|---|---|---|
| < 520px | 铺满全宽 | 单列 |
| 520–899px | 480px 居中 | 单列 |
| 900–1439px | 880px 居中 | 列表两列、详情「时间轴 + 侧栏」、目的地自适应多列 |
| ≥ 1440px | 1120px 居中 | 列表三列 |

实测各断点的内容栏宽度见 `scripts/dev/check-widths.cjs`（`node scripts/dev/check-widths.cjs <token>`）。

实现要点：`--zl-content-width` 令牌控制宽度；`.zl-list` 统一列表栅格；详情页用 `flex-direction: row-reverse` 让时间轴在 DOM 末尾却显示在左侧，手机上顺序不变。
## 城市封面

`destination.cover_url` 存相对路径（如 `/covers/shanghai.jpg`），文件放在 `apps/web/public/covers/`：

| 城市 | 文件 | 授权 |
|---|---|---|
| 上海 | `shanghai.jpg` | CC0 |
| 苏州 | `suzhou.jpg` | CC0 |
| 杭州 | `hangzhou.jpg` | CC BY 3.0 |
| 南京 | `nanjing.jpg` | CC BY-SA 2.0 |

来源、作者与替换方法见 [apps/web/public/covers/CREDITS.md](apps/web/public/covers/CREDITS.md)。

未设置封面或图片加载失败时，卡片自动回退为渐变色块，不会出现破图。

同一张封面也用在内页：首页「热门目的地」点进城市详情后，页面顶部展示 200px 高的城市风貌图，
城市名与简介压在图上（带压暗层保证可读性）。没有封面或加载失败时回退渐变色块。

### 景点配图

`poi.cover_url` 指向 `apps/web/public/poi/<id>.jpg`，来源与授权见
[apps/web/public/poi/CREDITS.md](apps/web/public/poi/CREDITS.md)。

24 个景点中 23 个已配图（维基百科条目主图，横向构图）；**餐饮与住宿共 20 条暂无配图** ——
免费授权素材缺少门店照片，卡片回退为渐变色块 + 名称首字，不会出现破图。

行程详情页的节点卡因此能展示「左图右文」：图片缺失时同样回退色块，布局不塌。
## 头像上传

| 接口 | 说明 |
|---|---|
| `POST /api/v1/me/avatar` | 传 `dataUrl`，服务端落对象存储并写回资料 |
| `GET /api/v1/avatars/{userId}/{file}` | 头像读取（公开，便于 `<img>` 直接引用） |

实现要点：

- 前端用 canvas 把图片压到最长边 512px、JPEG 0.86，避免上传原图（几 MB）。
- 服务端校验 MIME（仅 JPEG/PNG/WebP）与解码后大小（≤2MB），路径只接受 `数字 id + 固定文件名`，防目录穿越。
- 存 MinIO，`avatar_url` 记相对路径 `/api/v1/avatars/...`，由服务端中转读取——不用预签名地址，因为它 5 分钟就过期、页面缓存失效后会变破图。
- 头像地址同时写进会话（`SessionUser.avatarUrl`），登录后无需额外请求即可渲染。
## 内容供给

### 批量导入（后台 → 内容库 → 批量导入）

用 Excel 整理后另存 CSV，粘贴或上传即可。列顺序无关，按表头名匹配。

| 列 | 必需 | 说明 |
|---|---|---|
| 城市 | ✅ | 必须是已开通城市（填中文名） |
| 类型 | ✅ | 景点 / 餐饮 / 住宿 |
| 名称 | ✅ | 同城同名视为同一条内容 |
| 地址、开放时间、人均价格、封面图 | | 留空则不覆盖 |
| 建议时长 | | 0–720 的整数（分钟） |
| 标签 | | 多个用 `|` 或 `,` 分隔，未知标签自动忽略 |
| 状态 | | 上架 / 下架，默认上架 |
| 纬度、经度 | | 两个都填才生效；决定交通耗时是否按实际距离计算 |

预览会标出每行的动作（新增 / 更新 / 跳过）和校验错误，只有通过校验的行才会写库。
导入的内容 `source = 'import'`，与手工录入区分。

### 交通耗时

`TransportService` 按点位坐标算距离，再按时速折算：

| 距离 | 方式 | 折算 |
|---|---|---|
| ≤ 1.5km | 步行 | 4.5 km/h，最少 5 分钟 |
| 1.5–12km | 地铁 | 18 km/h + 8 分钟进出站 |
| 12–30km | 驾车 | 25 km/h + 5 分钟 |
| ≥ 30km | 驾车（跨城） | 55 km/h + 10 分钟 |

点位没有坐标时退回固定值（景点间地铁 30 分钟、午餐步行 15 分钟、晚餐公交 20 分钟），
行为与之前一致，不会因为缺数据报错。

### 交通耗时的两阶段计算

| 阶段 | 方法 | 依据 | 耗时 |
|---|---|---|---|
| 生成中途 | `estimateLocal()` | 直线距离 ÷ 假设时速 | 同步，不联网 |
| 生成收尾 | `refine()` | 高德路径规划（步行 / 公交换乘 / 驾车） | 每段 ≤2.5s，总预算 12s |

之所以分开：生成要算十来段，全用高德会把 2 秒的生成拖到几十秒；但也不能把直线距离当最终结果。

校正后还会做两件事：

- **重排时间轴**：交通耗时变了，后续节点的起止时间跟着顺延，避免「标注 86 分钟却按原时间开始」
- **步行兜底**：步行超 45 分钟改用公共交通（西湖绕湖这种情况，直线 3.6km 实际要走 6.2km）

实测西湖绕湖路段真实倍数（路网 / 直线）：1.34、1.37、1.59、2.20、**2.59**，平均 **1.82**。
所以直线估算会系统性低估，必须校正。

结果按「坐标对 + 交通方式 + 城市」缓存 7 天；同一单第二次生成从 2 秒降到 0.3 秒。

### 坐标补全

后台「内容库 → 补全坐标」按地址批量反查坐标（每次最多 50 条）：

- 依次尝试：原始地址 → `城市+地址` → `城市+名称`
- 命中高德限流会自动退避重试，不当作「查不到」
- 只写 `lat` / `lng` 两个字段，高德返回的名称、地址等一律不落库

配置 `AMAP_KEY` 后，1.5–12km 与 12km 以上会优先调高德路径规划取真实耗时（Redis 缓存 7 天）；
未配置也能正常出方案，只是精度依赖直线距离。

演示数据 44 个点位已全部补全坐标，实测交通耗时不再固定：

| 路段 | 距离 | 结果 |
|---|---|---|
| 西湖断桥 → 新白鹿餐厅 | 1.1km | 步行 11 分钟 |
| 新白鹿餐厅 → 龙井村茶园 | 5.2km | 地铁 27 分钟 |
| 龙井村茶园 → 外婆家 | 7.2km | 地铁 32 分钟 |
| 灵隐寺 → 知味观 | 6.9km | 地铁 28 分钟 |
## 开发期服务重启的处理

`scripts\dev.ps1` 用 `nest start --watch` 跑 API，**任何后端改动都会让 API 停机 8–10 秒**（实测采样：2.1s 断开，11.0s 恢复）。

三处配套处理：

| 位置 | 行为 |
|---|---|
| `dev.ps1 -Status` | 三态显示：运行中 / **重启中** / 未启动。`api` 用 TCP 探健康接口（不用 `Invoke-WebRequest`，它单次约 2 秒），其余按端口判断（Vite 不响应 HTTP/1.0） |
| `@zhilv/api-client` | GET 请求遇到 500/502/503/504 或网络失败时退避重试 1.5s + 3s；POST/PATCH 不重试，避免重复生成行程、重复下单 |
| 首页 | 文案改为「服务正在重启，请稍候重试」，并每 3 秒自动重试，最多 3 次 |

`dev.ps1 -Stop` 现在会按**端口**找真正的监听进程 —— watch 模式下 PID 文件里的父进程可能已被子进程替换，只杀 PID 文件会漏。
## 行前准备清单

行程详情页的「行前准备」卡片，按行程条件生成条目，同行人共享进度。

| 接口 | 说明 |
|---|---|
| `GET /api/v1/trips/:id/checklist` | 首次访问时生成，按分类分组返回 |
| `PATCH /api/v1/trips/:id/checklist/:itemId` | 勾选 / 取消，记录操作人与时间 |

生成规则全部可解释（见 `checklist.service.ts`）：

| 条件 | 追加的条目 |
|---|---|
| 始终 | 身份证、订单确认、充电宝、常用药 |
| 城市数 > 1 | 城际交通票 |
| 天数 ≥ 3 | 按天数备换洗衣物 |
| 带儿童 | 儿童证件、儿童零食 |
| 带长辈 | 日常用药、舒适防滑鞋 |
| 出发月份 11–2 / 6–8 / 3–5 | 保暖外套 / 防晒 / 薄外套与折伞 |
| 行程含「闭馆」标注的场馆 | 预约提醒 |

存储表 `trip_checklist_item`（无物理外键，逻辑关联 `trip_id`）。
## 最近删除与打印

### 删除与恢复

删除是软删除（`status='deleted'`、`purge_after = now() + 30 days`），30 天内可恢复。

| 接口 | 说明 |
|---|---|
| `GET /api/v1/trips/deleted` | 列出创建者自己的、仍在可恢复期内的行程 |
| `POST /api/v1/trips/:id/restore` | 恢复；状态按 `saved_at` 回到草稿或已确认 |

界面入口在「我的行程」列表底部的「最近删除」，显示剩余天数。

> 注意：目前**没有定时清理任务**，超过 30 天只是不再出现在列表里，记录仍在库中。

### 打印

行程详情页「打印」调用浏览器打印。打印时输出专用版面：

- 隐藏城市风貌图、日程切换条、预算卡、约束报告、行前准备、时间轴卡片、底部操作条与导航栏
- 输出**全部日程**（界面一次只看一天），按天分表列出：时间、安排、类型、交通、费用、开放时间与地址
- 页眉含城市、日期、同行人、预算；页脚注明数据来源与核实提醒
- 表格行设置 `break-inside: avoid`，避免跨页截断
## 内容详情页

| 路由 | 说明 |
|---|---|
| `/pois/:id` | 景点 / 餐饮 / 住宿详情 |

入口有两处：

- 城市详情页的卡片（整卡可点，支持键盘 Enter）
- 行程详情里点节点 → 「查看完整介绍」

页面展示封面、开放时间、建议时长、参考费用、地址、标签、外部链接（跳转到官方或预订页）、关联贴士，
并支持收藏 / 取消收藏；底部「用它规划行程」跳到条件输入页。

外部链接只做跳转，不抓取也不复制第三方内容。
### 用地图补全内容字段

后台「内容库 → 补全信息」（`POST /api/admin/v1/pois/enrich`）：

- 只补**空字段**（地址、营业时间），已有值一律不覆盖
- 同时写入一条「高德地图」外链（`https://www.amap.com/place/<id>`），供详情页跳转
- 记录 `vendor_ref`（高德 POI id）、`last_synced_at`、`extra.amap`
- 名称、评分、图片、评价**不落库** —— 第三方内容只做跳转，不复制

营业时间按分号截取第一段并限制在 128 字符内（列宽限制），避免把整串节假日说明写进去。

> 合规提示：地址与营业时间仅作参考信息展示，正式上线前应替换为自有采编或已授权来源。
## 图片与存储维护

### 图片压缩

`scripts\dev\compress-images.py`：限制最长边并重新编码，打印前后体积对比。

```
python scripts\dev\compress-images.py            # 预览
python scripts\dev\compress-images.py --apply    # 覆盖写入
```

当前设置：POI 640px/q76、城市封面 900px/q80。合计 5.91 MB → 1.86 MB（-69%）。

### 头像文件回收

头像走「上传新文件 + 改资料指向」，旧文件不会自动消失，会产生无人引用的孤儿文件。

| 时机 | 行为 |
|---|---|
| 换头像 | 写库成功后删除旧文件（`AvatarService.removeIfReplaced`） |
| 清空头像 | 资料更新时删除文件 |
| 历史存量 | 需手工比对 `app_user.avatar_url` 与对象存储后删除 |

删除只记日志、不阻断主流程：清理失败不应该让用户换不了头像。
## 数据库迁移

结构变更走版本化迁移，不再靠全量 `schema.sql` 覆盖。

```
scripts/sql/migrations/
  0001_baseline.sql          # 初始结构
  0002_trip_checklist.sql    # 行前准备清单
  0003_xxx.sql               # 以后的变更都新增文件，按编号递增
```

```powershell
cd apps\server
npm run db:migrate    # 应用未执行的迁移
npm run db:status     # 查看已应用 / 待应用
npm run db:baseline   # 既有库首次接入：把现有迁移标记为已应用（不执行 SQL）
```

规则：

1. 文件名 `NNNN_描述.sql`，按编号顺序执行，每个文件一个事务，失败整体回滚
2. 执行记录写入 `schema_migrations`，已记录的版本永不重复执行
3. 迁移只管**结构**；种子数据仍用 `seed-demo.sql` / `seed-admin.sql`
4. `scripts/sql/schema.sql` 只是结构快照，供查阅，不作为执行入口

首次部署由 `deploy.ps1` 自动调用 `db:migrate`，无需手工建表。

> 既有环境接入：如果库里已有表但没有迁移记录，`db:migrate` 会拒绝执行并提示先跑 `db:baseline`，避免误判成空库重跑一遍。
## 测试

| 类型 | 命令 | 需要服务 | 覆盖 |
|---|---|---|---|
| 单元测试 | `pnpm test` | 否 | 契约校验、CSV 解析、交通耗时估算 |
| 冒烟测试 | `pnpm test:smoke` | 是（`scripts\dev.ps1`） | 登录 → 行程 → 清单 → 内容 → 收藏 → 生成 → 删除 → 恢复 |

### 单元测试（Vitest）

```
apps/server/test/
  contracts.test.ts   # zod schema：合法输入 + 每条规则一个反例
  csv.test.ts         # Excel 导出的各种怪情形（BOM、引号、字段内逗号与换行）
  transport.test.ts   # haversine 与 estimateLocal 的距离分档边界
```

跑得快（约 2 秒）、不连数据库，适合每次改动都跑。`pnpm test:watch` 可监听改动。

### 冒烟测试（关键路径）

```powershell
# 先启动服务
powershell -ExecutionPolicy Bypass -File scripts\dev.ps1
# 再跑
pnpm test:smoke
```

覆盖 25 项检查，其中包括**异步生成任务的完整链路**（提交 → 轮询 → 校验天数与节点 → 删除 → 恢复 → 清理）。

注意：每次运行会真实创建一条行程并删除，因此「最近删除」里会多一条记录。
## 容器化部署

基础设施与实际应用分开：基础设施跑 Docker，应用也打成镜像，由 nginx 统一入口。

```powershell
# 全部启动（基础设施 + 应用）
powershell -ExecutionPolicy Bypass -File scripts\deploy.ps1 -App

# 改了代码需要重建镜像
powershell -ExecutionPolicy Bypass -File scripts\deploy.ps1 -App -Build
```

| 服务 | 镜像 | 说明 |
|---|---|---|
| `api` | `zhilv-api:local` | `node apps/server/dist/main.js` |
| `worker` | `zhilv-api:local` | 同镜像，command 换成 `dist/worker.js` |
| `web` | `zhilv-web:local` | nginx：C 端 + 管理端 + 反向代理 |

入口：

| 路径 | 指向 |
|---|---|
| `http://localhost:8080/` | C 端 |
| `http://localhost:8080/admin/` | 管理端 |
| `http://localhost:8080/api/v1/**` | API（nginx 反代到 `api:3000`） |

前端与接口同源，因此**不需要 CORS 白名单**。

### 两个环境变量

| 变量 | 默认 | 说明 |
|---|---|---|
| `WEB_PORT` | 8080 | nginx 对外端口 |
| `APP_ENV` | development | 传给 `NODE_ENV`；`production` 会强制关闭固定测试验证码 |

设成 `APP_ENV=production` 后，`AUTH_TEST_CODE_MODE` 必须为 false（`config/env.ts` 会直接拒绝启动），此时需要接入真实短信服务。

### 镜像构建要点

- 构建上下文是**仓库根目录**（需要 pnpm workspace 与 `tsconfig.base.json`）
- 应用与基础设施共用同一个 compose 项目名 `zhilv`，网络互通
- 容器内连接串用服务名：`postgres` / `redis` / `minio`，由 compose 覆盖 `.env` 里的 `127.0.0.1` 写法

### 已知限制

| 项 | 说明 |
|---|---|
| 镜像体积 | `zhilv-api` 约 506MB，含全部依赖（未做多阶段裁剪） |

## 许可证

当前未指定开源许可证。如需公开协作，建议补充 `LICENSE`（如 MIT / Apache-2.0）。
在补充之前，默认保留所有权利。

## 第三方数据与素材

- 城市封面与景点图片见 [`apps/web/public/poi/CREDITS.md`](apps/web/public/poi/CREDITS.md) 与
  [`apps/web/public/covers/CREDITS.md`](apps/web/public/covers/CREDITS.md)。
- 地图相关能力（地理编码、路径耗时校正、内容字段补全）依赖高德开放平台。
  **地址与营业时间仅作参考信息展示**，名称、评分、图片、评价不落库，外部链接只做跳转；
  正式上线前应替换为自有采编或已授权来源。