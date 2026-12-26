#!/usr/bin/env bash
# The fast checks: API build and tests, and the web build (which type-checks).
# CI and Claude's Stop hook both run this. Exits non-zero if anything fails.
#
# Needs JDK 21, Node 20+ and npm. The API tests start their own Postgres, and
# every value below is fake, so nothing here can reach production.
# The end-to-end tests are separate: cd web && npx playwright test
set -uo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.." || exit 1

# Gradle needs Java 17+ to start, so use a JDK 21 if the default isn't one.
is_21() { "$1/bin/java" -version 2>&1 | grep -q 'version "21'; }
if ! is_21 "${JAVA_HOME:-/nonexistent}"; then
  for dir in /usr/lib/jvm/*21*; do
    if is_21 "$dir"; then export JAVA_HOME="$dir"; break; fi
  done
fi

# These win over web/.env.production and web/.env.local.
export NEXT_PUBLIC_API_URL=http://localhost:8080/api/v1
export NEXT_PUBLIC_FIREBASE_API_KEY=fake-api-key
export NEXT_PUBLIC_FIREBASE_APP_ID=demo
export NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN=localhost
export NEXT_PUBLIC_FIREBASE_AUTH_EMULATOR_HOST=
export NEXT_PUBLIC_FIREBASE_PROJECT_ID=demo-research-board
export NEXT_TELEMETRY_DISABLED=1

check_api() { cd api && ./gradlew build --no-daemon --console=plain; }

check_web() {
  cd web || return 1
  # Install only when node_modules is missing or older than the lockfile.
  if [[ ! -f node_modules/.package-lock.json || package-lock.json -nt node_modules/.package-lock.json ]]; then
    npm ci --no-audit --no-fund || return 1
  fi
  npm run build
}

logs="$(mktemp -d)"
trap 'rm -rf "$logs"' EXIT

(check_api) > "$logs/api" 2>&1 & api=$!
(check_web) > "$logs/web" 2>&1 & web=$!

failed=0
report() { # name, pid
  if wait "$2"; then
    echo "PASS $1"
  else
    failed=1
    echo "FAIL $1"
    tail -n 35 "$logs/$1"
  fi
}
report api "$api"
report web "$web"
exit "$failed"
