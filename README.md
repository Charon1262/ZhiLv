# 知旅

旅行方案智能规划 · 行程管理 · 出行助手。设计文档见 `docs/`，交互原型见 `prototype/`。

## 目录结构

```
zhilv/
├── apps/
│   ├── server/          # NestJS 模块化单体（api）+ 独立 worker 入口
│   ├── web/             # C 端移动 Web（Vue 3 + Vite + Vant）
│   └── admin/           # 运营后台（Vue 3 + Vite + Element Plus）
├── packages/
│   ├── contracts/       # 三端共享：枚举、领域类型、错误码
│   ├── api-client/      # 统一请求封装（解包、错误码、token）
│   └── ui/              # 设计令牌（CSS 变量）与共用常量
├── infra/docker/        # 本地基础设施 compose（PG / Redis / MinIO）
├── scripts/
│   ├── deploy.ps1       # 一键起停本地基础设施
│   └── sql/schema.sql   # 建表脚本（36 表）
├── docs/                # 需求、设计、规范
└── prototype/           # 交互原型
```

## 环境要求

- Node.js 20–22（`.nvmrc` 指定 22）
- pnpm 9
- Docker Desktop（本地基础设施）

## 启动步骤

```powershell
# 1. 基础设施（PostgreSQL / Redis / MinIO）
powershell -ExecutionPolicy Bypass -File scripts\deploy.ps1

# 2. 应用进程（api / worker / web / admin 一次起齐）
powershell -ExecutionPolicy Bypass -File scripts\dev.ps1

# 查看状态 / 全部停止
powershell -ExecutionPolicy Bypass -File scripts\dev.ps1 -Status
powershell -ExecutionPolicy Bypass -File scripts\dev.ps1 -Stop
```

首次运行或改动 `packages/contracts` 后，需要先构建契约包：

```powershell
pnpm install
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

**M13 导出 PDF（已完成）**

| 接口 | 说明 |
|---|---|
| `POST /api/v1/trips/{id}/export` | 提交导出（异步任务，202） |
| `GET /api/v1/trips/{id}/exports` | 我的导出记录（仅本人） |
| `GET /api/v1/exports/{id}/download` | 302 到对象存储的临时签名地址（5 分钟） |

实现要点：worker 用 `playwright-core` 渲染 HTML → PDF（开发期 `PDF_BROWSER_CHANNEL=msedge` 复用本机 Edge，生产改 chromium），文件存 MinIO，路径 `exports/{tripId}/xxx.pdf`。

未实现：M09 AI 提案、M14/M16/M17 内容后台、M18–M20 治理。
