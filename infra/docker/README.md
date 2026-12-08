# 本地基础设施（Docker Compose）

对应设计：`docs/design/02.整体架构设计.md` §2.5、`docs/design/03.数据库设计.md`

## 包含什么

| 服务 | 镜像 | 端口（仅本机） | 用途 |
|---|---|---|---|
| PostgreSQL 16 | `postgres:16` | 5432 | 主数据库，建表由迁移执行器负责 |
| Redis 7 | `redis:7-alpine` | 6379 | 会话、验证码、任务进度、队列（AOF 已开） |
| MinIO | `bitnamilegacy/minio:latest` | 9000 / 9001 | 兼容 S3 的对象存储，启动时自动建桶 `zhilv` |

## 一键启动

在仓库根目录执行：

```powershell
powershell -ExecutionPolicy Bypass -File scripts\deploy.ps1
```

脚本会：启动容器 → 等待三个服务 healthy → 校验建表结果（表数、pg_trgm、物理外键数）→ 打印连接信息。

其它用法：

```powershell
powershell -ExecutionPolicy Bypass -File scripts\deploy.ps1 -Status   # 只看状态
powershell -ExecutionPolicy Bypass -File scripts\deploy.ps1 -Down     # 停止，保留数据
powershell -ExecutionPolicy Bypass -File scripts\deploy.ps1 -Reset    # 停止并清空数据卷（会重新建库建表）
```

## 连接信息

| 项 | 值 |
|---|---|
| PostgreSQL | `localhost:5432`，库 `zhilv`，用户 `zhilv`，密码见 `.env` |
| Redis | `localhost:6379`，密码见 `.env` |
| MinIO API | `http://localhost:9000` |
| MinIO 控制台 | `http://localhost:9001` |

账号密码集中在 `.env`（已加入 `.gitignore`）。首次运行若没有 `.env`，部署脚本会从 `.env.example` 复制一份。

> 端口均绑定 `127.0.0.1`，局域网内其它设备访问不到。若需要用手机联调，把 compose 里的 `127.0.0.1:` 去掉即可。

## 两个实现说明

**1. 为什么用 `bitnamilegacy/minio` 而不是 `minio/minio`**

MinIO 在 2025 年停止了公开镜像分发：Docker Hub 的 `minio/minio` 与 `quay.io/minio/minio` 均返回 denied/401，官方二进制下载站 `dl.min.io` 返回 410。Bitnami 的归档镜像内含同版本 MinIO 服务端与 `mc` 客户端，S3 语义（含预签名 URL）完整，因此改用该镜像。

切换回官方镜像时，只需把 `image` 改回 `minio/minio`，并把数据卷挂载点从 `/bitnami/minio/data` 改为 `/data`。

**2. 建表只在首次启动执行**

建表不再由 initdb 自动完成，改由迁移执行器负责（这样 `schema_migrations` 才有记录）：

```powershell
cd apps\server
npm run db:migrate        # 应用未执行的迁移
npm run db:status         # 查看已应用 / 待应用
npm run db:baseline       # 既有库首次接入时做基线对齐（不执行 SQL）
```

结构变更请新增 `scripts/sql/migrations/0003_xxx.sql`，不要直接改 `schema.sql`（它只是快照）。
```

## 数据与备份

三个命名卷：`zhilv-pgdata`、`zhilv-redisdata`、`zhilv-miniodata`。`down` 不会删除它们，`down -v` 才会。

备份示例：

```powershell
docker exec zhilv-postgres pg_dump -U zhilv -d zhilv -Fc -f /tmp/zhilv.dump
docker cp zhilv-postgres:/tmp/zhilv.dump .\backup\zhilv-$(Get-Date -Format yyyyMMdd).dump
```
## 应用容器

`docker-compose.app.yml` 定义 API / worker / nginx 三个服务，与基础设施共用 `zhilv` 网络：

```
infra/docker/
  Dockerfile.api       # API 与 worker 共用
  Dockerfile.web       # 构建两个前端，nginx 托管
  nginx.conf           # / → C 端，/admin/ → 管理端，/api/ → API
  docker-compose.app.yml
```

启动：

```powershell
powershell -ExecutionPolicy Bypass -File scripts\deploy.ps1 -App
```

单独用 compose：

```powershell
docker compose --env-file infra/docker/.env `
  -f infra/docker/docker-compose.yml `
  -f infra/docker/docker-compose.app.yml up -d --build
```

管理端在 `/admin/` 子路径下，构建时通过 `ADMIN_BASE=/admin/` 切换 vite 的 `base`，
路由用 `createWebHistory(import.meta.env.BASE_URL)` 跟随，开发期仍是根路径。

### 高德地图 Key（构建期注入）

C 端方案页的地图卡用高德 JS API，Key 属**前端公开配置**（靠控制台安全域名约束），
构建期通过 build args 打进静态产物，**不写进仓库**：

1. 在 `infra/docker/.env` 里填 `VITE_AMAP_JS_KEY=<你的 Web端(JS API) Key>`；
2. `Dockerfile.web` 用 `ARG VITE_AMAP_JS_KEY` 接收，`docker-compose.app.yml` 的 `build.args` 从上面这个环境变量取值；
3. 留空也能构建：前端会走「地图暂不可用，可继续看时间轴」的降级，不影响方案页其它功能。

本地 `pnpm dev` 时同理，Key 放在 `apps/web/.env`（已 gitignore）。
上线前记得在高德控制台把实际域名加入该 Key 的**安全域名**，否则 Key 可被任意第三方复用。

> 同一台机器上同时跑 `scripts\dev.ps1` 与本容器栈时，两者共享同一个 Redis 队列，
> 生成任务可能被任一 worker 取走。日常开发建议只留一种。

**开发态与容器栈的切换**（推荐日常只留一种）：

```powershell
# 只停应用容器（api / worker / web），保留 PG / Redis / MinIO —— 开发态需要它们常驻
docker stop zhilv-api zhilv-worker zhilv-web

# 需要演示时再拉起（镜像已存在，不会重新构建）
powershell -ExecutionPolicy Bypass -File scripts\deploy.ps1 -App
```

注意 `scripts\deploy.ps1 -Down -App` 会把**基础设施一起停掉**，本地 `pnpm dev` 也会随之挂掉；
开发期间停容器栈请用上面的 `docker stop`。