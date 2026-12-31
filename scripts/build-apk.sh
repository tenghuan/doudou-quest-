#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ANDROID_DIR="${ROOT_DIR}/android-parent"
DIST_DIR="${ROOT_DIR}/dist"
IMAGE_TAG="doudou-parent-apk-builder:local"
GRADLE_CACHE_VOL="doudou-parent-gradle-cache"
ANDROID_CACHE_VOL="doudou-parent-android-cache"
OUTPUT_APK="${ANDROID_DIR}/app/build/outputs/apk/debug/app-debug.apk"
TARGET_APK="${DIST_DIR}/doudou-parent.apk"

if ! docker info >/dev/null 2>&1; then
  echo "错误：Docker 未启动，请先打开 Docker Desktop 或启动 dockerd 后再运行 scripts/build-apk.sh。" >&2
  exit 1
fi

echo "==> [1/3] 构建 Android APK 编译镜像 (${IMAGE_TAG})..."
docker build --platform=linux/amd64 -f "${ANDROID_DIR}/Dockerfile.apk" -t "${IMAGE_TAG}" "${ANDROID_DIR}"

echo "==> [2/3] 运行单元测试 (ServerConfigTest) 并构建 Debug APK..."
docker run --rm --platform=linux/amd64 \
  -v "${ANDROID_DIR}:/workspace" \
  -v "${GRADLE_CACHE_VOL}:/root/.gradle" \
  -v "${ANDROID_CACHE_VOL}:/root/.android" \
  -e GRADLE_USER_HOME=/root/.gradle \
  "${IMAGE_TAG}" \
  gradle --no-daemon testDebugUnitTest assembleDebug

if [[ ! -s "${OUTPUT_APK}" ]]; then
  echo "错误：未找到有效的 APK 输出文件: ${OUTPUT_APK}" >&2
  exit 1
fi

echo "==> [3/3] 导出 APK 到 ${TARGET_APK}..."
mkdir -p "${DIST_DIR}"
cp "${OUTPUT_APK}" "${TARGET_APK}"
ls -lh "${TARGET_APK}"
echo "构建完成：${TARGET_APK}"
