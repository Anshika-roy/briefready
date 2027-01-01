#!/usr/bin/env bash
set -euo pipefail

# BriefReady PostgreSQL + uploads backup script (Linux/macOS / Docker Compose host)
STAMP="$(date -u +%Y%m%d_%H%M%S)"
OUT_DIR="${BACKUP_DIR:-./backups/${STAMP}}"
mkdir -p "${OUT_DIR}"

echo "Backing up PostgreSQL database..."
docker compose exec -T db pg_dump -U "${POSTGRES_USER:-postgres}" -d "${POSTGRES_DB:-briefready}" -Fc > "${OUT_DIR}/briefready.dump"

echo "Backing up uploaded documents volume..."
docker compose cp app:/app/uploads "${OUT_DIR}/uploads"

echo "Backup complete: ${OUT_DIR}"
echo "Restore DB: docker compose exec -T db pg_restore -U postgres -d briefready --clean < ${OUT_DIR}/briefready.dump"
