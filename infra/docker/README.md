# 本地基础设施（Docker Compose）

对应设计：`docs/design/02.整体架构设计.md` §2.5、`docs/design/03.数据库设计.md`

## 包含什么

| 服务 | 镜像 | 端口（仅本机） | 用途 |
|---|---|---|---|
| PostgreSQL 16 | `postgres:16` | 5432 | 主数据库，首次启动自动执行 `scripts/sql/schema.sql` |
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

`scripts/sql/schema.sql` 挂载到 `/docker-entrypoint-initdb.d/`，PostgreSQL 仅在数据目录为空时执行。改了 schema 之后要重新生效，有两种方式：

```powershell
# 方式一：清库重建（会丢数据）
powershell -ExecutionPolicy Bypass -File scripts\deploy.ps1 -Reset

# 方式二：手工执行
docker exec -i zhilv-postgres psql -U zhilv -d zhilv < scripts\sql\schema.sql
```

## 数据与备份

三个命名卷：`zhilv-pgdata`、`zhilv-redisdata`、`zhilv-miniodata`。`down` 不会删除它们，`down -v` 才会。

备份示例：

```powershell
docker exec zhilv-postgres pg_dump -U zhilv -d zhilv -Fc -f /tmp/zhilv.dump
docker cp zhilv-postgres:/tmp/zhilv.dump .\backup\zhilv-$(Get-Date -Format yyyyMMdd).dump
```
