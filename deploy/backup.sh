#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DATA_DIR="${SCRIPT_DIR}/data"
BACKUP_DIR="${BACKUP_DIR:-${SCRIPT_DIR}/backups}"
RETENTION_DAYS="${RETENTION_DAYS:-14}"
STAMP="$(date +%Y%m%d-%H%M%S)"
TMP_DB_NAME=".doudou-backup-${STAMP}.db"
TMP_DB_HOST="${DATA_DIR}/${TMP_DB_NAME}"
DEST_DB="${BACKUP_DIR}/doudou-${STAMP}.db"
DEST_DB_GZ="${DEST_DB}.gz"
DEST_UPLOADS="${BACKUP_DIR}/uploads-${STAMP}.tar.gz"

mkdir -p "${BACKUP_DIR}"

cleanup() {
  rm -f "${TMP_DB_HOST}" "${DEST_DB}"
}
trap cleanup EXIT

cd "${SCRIPT_DIR}"

if [[ -f "${DATA_DIR}/doudou.db" ]]; then
  if command -v docker >/dev/null 2>&1 && docker compose ps --status running --services 2>/dev/null | grep -qx "app"; then
    echo "==> 使用运行中容器执行 SQLite 在线一致性备份..."
    docker compose exec -T app sqlite3 /data/doudou.db ".backup '/data/${TMP_DB_NAME}'"
    mv "${TMP_DB_HOST}" "${DEST_DB}"
  elif command -v sqlite3 >/dev/null 2>&1; then
    echo "==> 容器未运行，使用宿主机 sqlite3 执行一致性备份..."
    sqlite3 "${DATA_DIR}/doudou.db" ".backup '${DEST_DB}'"
  else
    echo "错误：app 容器未运行且宿主机未安装 sqlite3，无法安全备份 SQLite 数据库。" >&2
    exit 1
  fi

  gzip -f "${DEST_DB}"
  echo "数据库已备份：${DEST_DB_GZ}"
else
  echo "提示：未发现 ${DATA_DIR}/doudou.db，跳过数据库备份。"
fi

if [[ -d "${DATA_DIR}/uploads" ]]; then
  tar -czf "${DEST_UPLOADS}" -C "${DATA_DIR}" uploads
  echo "上传图片已备份：${DEST_UPLOADS}"
else
  echo "提示：未发现 ${DATA_DIR}/uploads，跳过图片备份。"
fi

echo "==> 清理 ${RETENTION_DAYS} 天前的旧备份..."
find "${BACKUP_DIR}" -type f \( -name 'doudou-*.db.gz' -o -name 'uploads-*.tar.gz' \) -mtime "+${RETENTION_DAYS}" -delete
echo "备份任务完成。"
