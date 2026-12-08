#!/usr/bin/env bash
# =====================================================================
# 知旅 · 服务器一键部署（临时演示环境）
#
#   bash scripts/deploy-server.sh             首次部署 / 更新后重启（会在服务器上构建镜像）
#   bash scripts/deploy-server.sh --no-build  使用已载入的镜像启动（不构建，适合小内存机器）
#   bash scripts/deploy-server.sh --status    查看状态
#   bash scripts/deploy-server.sh --stop      停止应用容器（保留数据）
#
# 设计原则：
#   1. 所有密码随机生成，只写进服务器本地 .env，不入库也不打印到日志文件
#   2. 已存在的 .env 不覆盖：重复执行不会改动密钥（换密钥会让数据解不开）
#   3. 种子数据只在空库时灌一次（seed 脚本不幂等）
#
# 演示环境的取舍：NODE_ENV=development 保留固定验证码 123456，
# 因此**任何知道地址的人都能登录任意手机号**。演示结束后请及时执行 --stop。
# =====================================================================
set -euo pipefail

REPO_URL="${REPO_URL:-https://github.com/Charon1262/ZhiLv.git}"
APP_DIR="${APP_DIR:-/opt/zhilv}"
WEB_PORT="${WEB_PORT:-80}"
APP_ENV="${APP_ENV:-development}"
DEMO_CODE="${DEMO_CODE:-123456}"
NO_BUILD=0
for arg in "$@"; do
  [ "$arg" = "--no-build" ] && NO_BUILD=1
done

COMPOSE_ARGS=()
RED='\033[31m'; GREEN='\033[32m'; CYAN='\033[36m'; YELLOW='\033[33m'; DIM='\033[2m'; NC='\033[0m'
log()  { printf "${CYAN}[%s]${NC} %s\n" "$(date +%H:%M:%S)" "$*"; }
ok()   { printf "${GREEN}[完成]${NC} %s\n" "$*"; }
warn() { printf "${YELLOW}[注意]${NC} %s\n" "$*"; }
die()  { printf "${RED}[错误]${NC} %s\n" "$*" >&2; exit 1; }

command -v docker >/dev/null 2>&1 || die "未安装 Docker，请先安装：https://docs.docker.com/engine/install/"
docker compose version >/dev/null 2>&1 || die "缺少 docker compose 插件（docker-compose-plugin）"

gen_hex() {
  if command -v openssl >/dev/null 2>&1; then
    openssl rand -hex "$1"
  else
    head -c "$1" /dev/urandom | od -An -tx1 | tr -d ' \n'
  fi
}

setup_compose_args() {
  COMPOSE_ARGS=(compose --env-file infra/docker/.env -f infra/docker/docker-compose.yml -f infra/docker/docker-compose.app.yml)
}

# ---------------- 状态 / 停止 ----------------
if [ "${1:-}" = "--status" ]; then
  cd "$APP_DIR" 2>/dev/null || die "应用目录不存在：$APP_DIR"
  setup_compose_args
  docker "${COMPOSE_ARGS[@]}" ps
  exit 0
fi

if [ "${1:-}" = "--stop" ]; then
  cd "$APP_DIR" 2>/dev/null || die "应用目录不存在：$APP_DIR"
  setup_compose_args
  docker "${COMPOSE_ARGS[@]}" stop api worker web
  ok "应用容器已停止（数据库与数据保留），重新启动：bash scripts/deploy-server.sh"
  exit 0
fi

# ---------------- 1. 拉取代码 ----------------
log "[1/6] 获取代码"
if [ -d "$APP_DIR/.git" ]; then
  git -C "$APP_DIR" fetch --depth 1 origin main
  git -C "$APP_DIR" reset --hard origin/main
else
  mkdir -p "$(dirname "$APP_DIR")"
  git clone --depth 1 "$REPO_URL" "$APP_DIR"
fi
cd "$APP_DIR"
ok "代码就绪：$(git rev-parse --short HEAD) $(git log -1 --pretty=%s)"

# ---------------- 2. 生成环境变量 ----------------
log "[2/6] 准备环境变量"
if [ ! -f infra/docker/.env ]; then
  cat > infra/docker/.env <<EOF
POSTGRES_DB=zhilv
POSTGRES_USER=zhilv
POSTGRES_PASSWORD=$(gen_hex 16)
POSTGRES_PORT=5432
REDIS_PASSWORD=$(gen_hex 16)
REDIS_PORT=6379
MINIO_ROOT_USER=zhilv
MINIO_ROOT_PASSWORD=$(gen_hex 16)
MINIO_API_PORT=9000
MINIO_CONSOLE_PORT=9001
MINIO_BUCKET=zhilv
WEB_PORT=$WEB_PORT
APP_ENV=$APP_ENV
# 高德 Web 端(JS API) Key：公开配置，构建时注入前端；留空则方案页地图卡降级
VITE_AMAP_JS_KEY=${VITE_AMAP_JS_KEY:-}
EOF
  chmod 600 infra/docker/.env
  ok "已生成 infra/docker/.env（随机数据库与存储密码）"
else
  # 端口可能被改成 80，确保与传入值一致
  sed -i "s/^WEB_PORT=.*/WEB_PORT=$WEB_PORT/" infra/docker/.env
  # 旧版本的 .env 没有地图 Key 这一行：补一个空值，避免构建时静默降级
  if ! grep -q '^VITE_AMAP_JS_KEY=' infra/docker/.env; then
    printf 'VITE_AMAP_JS_KEY=%s\n' "${VITE_AMAP_JS_KEY:-}" >> infra/docker/.env
    ok "已为既有 .env 补上 VITE_AMAP_JS_KEY"
  fi
  ok "复用已有 infra/docker/.env（未改动密码）"
fi

AMAP_JS_KEY_VALUE=$(grep -E '^VITE_AMAP_JS_KEY=' infra/docker/.env | cut -d= -f2- || true)
if [ -z "${AMAP_JS_KEY_VALUE:-}" ]; then
  warn "VITE_AMAP_JS_KEY 为空：方案页地图卡会降级为「地图暂不可用」（其它功能不受影响）"
  warn "需要地图请执行：export VITE_AMAP_JS_KEY=<高德 Web端(JS API) Key> 后重跑本脚本"
fi

if [ ! -f apps/server/.env ]; then
  cat > apps/server/.env <<EOF
NODE_ENV=$APP_ENV
PORT=3000
# 容器内由 compose 覆盖成服务名，此处仅占位
DATABASE_URL=postgres://placeholder
REDIS_URL=redis://placeholder
CORS_ORIGINS=
LOG_LEVEL=info

S3_ENDPOINT=http://minio:9000
S3_REGION=us-east-1
S3_BUCKET=zhilv
S3_ACCESS_KEY=$(grep -E '^MINIO_ROOT_USER=' infra/docker/.env | cut -d= -f2-)
S3_SECRET_KEY=$(grep -E '^MINIO_ROOT_PASSWORD=' infra/docker/.env | cut -d= -f2-)
S3_FORCE_PATH_STYLE=true

# ⚠ 这两个密钥一旦使用就不能更换：换了手机号会解不开或查不到账号
PHONE_ENC_KEY=$(gen_hex 32)
PHONE_HMAC_KEY=$(gen_hex 24)

AUTH_TEST_CODE_MODE=true
AUTH_TEST_CODE=$DEMO_CODE
AUTH_SESSION_TTL_SECONDS=2592000
AUTH_CODE_RATE_LIMIT=5
AUTH_CODE_RATE_WINDOW_SECONDS=60
ADMIN_SESSION_TTL_SECONDS=28800
AUTH_AGREEMENT_VERSION=2026-11
AUTH_AGREEMENT_EFFECTIVE_AT=2026-11-01

# 第三方能力：留空则降级，需要时手动填写后重启
AMAP_KEY=
DEEPSEEK_API_KEY=
DEEPSEEK_BASE_URL=https://api.deepseek.com
DEEPSEEK_MODEL=deepseek-chat
EOF
  chmod 600 apps/server/.env
  ok "已生成 apps/server/.env（随机加密密钥）"
else
  ok "复用已有 apps/server/.env（未改动密钥）"
fi

setup_compose_args

# ---------------- 3. 构建并启动 ----------------
if [ "$NO_BUILD" = "1" ]; then
  log "[3/6] 使用已载入的镜像启动容器"
  for img in zhilv-api:local zhilv-web:local; do
    docker image inspect "$img" >/dev/null 2>&1 || die "缺少镜像 $img，请先在本机 docker save 后上传并 docker load"
  done
  docker "${COMPOSE_ARGS[@]}" up -d
else
  log "[3/6] 构建镜像并启动容器（首次约 3–8 分钟，内存不足请改用 --no-build）"
  docker "${COMPOSE_ARGS[@]}" up -d --build
fi

log "[4/6] 等待 api 健康"
deadline=$(( $(date +%s) + 180 ))
while :; do
  state=$(docker inspect --format '{{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}}' zhilv-api 2>/dev/null || echo none)
  [ "$state" = "healthy" ] && break
  [ "$(date +%s)" -ge "$deadline" ] && die "api 未在 180 秒内就绪，查看日志：docker logs zhilv-api --tail 80"
  sleep 3
done
ok "api 已就绪"

# ---------------- 4. 数据库迁移 ----------------
log "[5/6] 执行数据库迁移"
docker exec -w /app/apps/server zhilv-api node scripts/migrate.mjs

# ---------------- 5. 种子数据（仅空库）----------------
SEEDED_NOW=0
count=$(docker exec zhilv-postgres psql -U zhilv -d zhilv -tAc "select count(*) from destination" 2>/dev/null | tr -d '[:space:]')
if [ "$count" = "0" ]; then
  log "检测到空库，灌入演示数据"
  docker exec -i zhilv-postgres psql -U zhilv -d zhilv < scripts/sql/seed-demo.sql > /dev/null
  docker exec -i zhilv-postgres psql -U zhilv -d zhilv < scripts/sql/seed-admin.sql > /dev/null
  SEEDED_NOW=1
  ok "演示数据已灌入（4 城市 / 44 点位 / 后台账号）"
else
  ok "已有 $count 个城市，跳过种子数据"
fi

# ---------------- 6. 重置后台密码 ----------------
ADMIN_PASSWORD=""
if [ "$SEEDED_NOW" = "1" ]; then
  log "[6/6] 生成后台随机密码"
  ADMIN_PASSWORD=$(gen_hex 6)
  HASH=$(docker exec -e PW="$ADMIN_PASSWORD" -w /app/apps/server zhilv-api \
    node -e 'const{scryptSync,randomBytes}=require("crypto");const s=randomBytes(16);const h=scryptSync(process.env.PW,s,64);console.log("scrypt$"+s.toString("hex")+"$"+h.toString("hex"))')
  docker exec zhilv-postgres psql -U zhilv -d zhilv -q \
    -c "update admin_user set password_hash = '$HASH' where username in ('admin','editor')" > /dev/null
  ok "后台账号密码已重置"
else
  log "[6/6] 跳过密码重置（非首次部署）"
fi

# ---------------- 防火墙 ----------------
if command -v ufw >/dev/null 2>&1 && ufw status 2>/dev/null | grep -q "Status: active"; then
  ufw allow "$WEB_PORT"/tcp >/dev/null 2>&1 && ok "已放行 ufw 端口 $WEB_PORT"
fi
if command -v firewall-cmd >/dev/null 2>&1 && firewall-cmd --state >/dev/null 2>&1; then
  firewall-cmd --permanent --add-port="$WEB_PORT"/tcp >/dev/null 2>&1
  firewall-cmd --reload >/dev/null 2>&1 && ok "已放行 firewalld 端口 $WEB_PORT"
fi

# ---------------- 汇总 ----------------
IP=$(curl -fsS --max-time 5 https://api.ipify.org 2>/dev/null || echo "<服务器公网IP>")
# 非 80 端口要把端口号带进地址，否则会给出打不开的链接
if [ "$WEB_PORT" = "80" ]; then PORT_SUFFIX=""; else PORT_SUFFIX=":$WEB_PORT"; fi
printf "\n${GREEN}================ 部署完成 ================${NC}\n"
printf "C 端      : http://%s%s/\n" "$IP" "$PORT_SUFFIX"
printf "运营后台  : http://%s%s/admin/\n" "$IP" "$PORT_SUFFIX"
printf "接口健康  : http://%s%s/api/v1/health\n" "$IP" "$PORT_SUFFIX"
if [ -n "${AMAP_JS_KEY_VALUE:-}" ]; then
  printf "方案地图  : 已启用（构建期已注入高德 Key）\n"
else
  printf "方案地图  : 未启用（VITE_AMAP_JS_KEY 为空，页面自动降级）\n"
fi
printf "\nC 端登录：任意手机号 + 验证码 %s\n" "$DEMO_CODE"
if [ -n "$ADMIN_PASSWORD" ]; then
  printf "后台账号：admin / %s\n" "$ADMIN_PASSWORD"
  printf "${DIM}（密码只显示这一次，请立即记录）${NC}\n"
else
  printf "后台账号：沿用上次部署的密码\n"
fi
printf "\n${YELLOW}演示环境风险${NC}\n"
printf "  固定验证码意味着任何知道地址的人都能登录任意手机号，\n"
printf "  演示结束后请及时下线：bash scripts/deploy-server.sh --stop\n"
printf "  云服务器还需在控制台安全组放行 %s 端口。\n\n" "$WEB_PORT"
