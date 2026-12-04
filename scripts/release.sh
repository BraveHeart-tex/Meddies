#!/usr/bin/env bash
set -Eeuo pipefail
# pnpm exec may reinstall first and print to stdout, corrupting the bookmark JSON.
export pnpm_config_verify_deps_before_run=false

stage=preflight
report_failure() {
  printf 'Release %s failed at %s. Stop; follow docs/deployment.md recovery.\n' "${GITHUB_SHA:-unknown}" "$stage" >&2
  if [[ -n "${GITHUB_STEP_SUMMARY:-}" ]]; then
    printf 'Release `%s` failed at **%s**. See docs/deployment.md recovery.\n' "${GITHUB_SHA:-unknown}" "$stage" >> "$GITHUB_STEP_SUMMARY"
  fi
}
trap report_failure ERR
# Bare `[[ ... ]]` assertions end in `|| false`: before bash 4.1 (macOS /bin/bash 3.2) a
# failing `[[ ]]` triggers neither `set -e` nor the ERR trap.
for name in GITHUB_SHA CLOUDFLARE_API_TOKEN CLOUDFLARE_ACCOUNT_ID VERCEL_TOKEN VERCEL_ORG_ID VERCEL_PROJECT_ID MEDICINES_WORKER_URL PRODUCTION_APP_URL WORKER_ACCESS_CLIENT_ID WORKER_ACCESS_CLIENT_SECRET; do
  if [[ -z "${!name:-}" ]]; then
    printf 'Missing release configuration: %s\n' "$name" >&2
    false
  fi
done
[[ "${RELEASE_SETUP_CONFIRMED:-}" == true ]] || false
[[ "$(git rev-parse HEAD)" == "$GITHUB_SHA" ]] || false
[[ "$MEDICINES_WORKER_URL" =~ ^https://[a-zA-Z0-9.-]+$ ]] || false
[[ "$PRODUCTION_APP_URL" =~ ^https://[a-zA-Z0-9.-]+$ ]] || false

deployment_file=$(mktemp)
worker_response_file=$(mktemp)
trap 'rm -f "$deployment_file" "$worker_response_file"' EXIT
run_stage() {
  stage=$1
  shift
  printf 'Release %s: %s\n' "$GITHUB_SHA" "$stage"
  "$@"
}

# Only the validated bookmark is logged; Wrangler's full response stays out of the summary.
stage=bookmark
printf 'Release %s: bookmark\n' "$GITHUB_SHA"
bookmark=$(pnpm exec wrangler d1 time-travel info meddies --config worker/wrangler.jsonc --json | node -e '
const fs = require("node:fs")
try {
  const { bookmark } = JSON.parse(fs.readFileSync(0, "utf8"))
  if (typeof bookmark !== "string" || !/^[a-fA-F0-9]+(?:-[a-fA-F0-9]+)+$/.test(bookmark)) throw new Error()
  process.stdout.write(bookmark)
} catch {
  console.error("Could not read a valid D1 Time Travel bookmark.")
  process.exit(1)
}
')
printf 'Release %s: pre-migration D1 Time Travel bookmark: %s\n' "$GITHUB_SHA" "$bookmark"
if [[ -n "${GITHUB_STEP_SUMMARY:-}" ]]; then
  printf 'Release `%s`: pre-migration D1 Time Travel bookmark: `%s`\n' "$GITHUB_SHA" "$bookmark" >> "$GITHUB_STEP_SUMMARY"
fi

# Wrangler records applied migrations in D1. Reapplying skips them, including no-op releases.
run_stage migrations pnpm exec wrangler d1 migrations apply meddies --remote --config worker/wrangler.jsonc
run_stage worker pnpm exec wrangler deploy --config worker/wrangler.jsonc --tag "$GITHUB_SHA"
stage=app
printf 'Release %s: app\n' "$GITHUB_SHA"
pnpm exec vercel deploy --prod --yes --token "$VERCEL_TOKEN" \
  --meta "githubCommitSha=$GITHUB_SHA" --meta githubCommitRef=main > "$deployment_file"
deployment_url=$(tail -n 1 "$deployment_file")
[[ "$deployment_url" =~ ^https://[a-zA-Z0-9.-]+\.vercel\.app$ ]] || false

stage=smoke
printf 'Release %s: smoke\n' "$GITHUB_SHA"
# Generated URLs may require Vercel authentication. Verify the public alias points
# to the deployment just created, then probe that alias without a bypass secret.
node --input-type=module - "$deployment_url" <<'JS'
const { PRODUCTION_APP_URL, VERCEL_ORG_ID, VERCEL_PROJECT_ID, VERCEL_TOKEN, GITHUB_SHA } = process.env
const endpoint = new URL(`https://api.vercel.com/v13/deployments/${new URL(PRODUCTION_APP_URL).hostname}`)
endpoint.searchParams.set('teamId', VERCEL_ORG_ID)
const response = await fetch(endpoint, {
  headers: { Authorization: `Bearer ${VERCEL_TOKEN}` },
  signal: AbortSignal.timeout(30000),
})
if (!response.ok) {
  console.error(`Production deployment verification failed (HTTP ${response.status}).`)
  process.exit(1)
}
const deployment = await response.json()
if (
  deployment.url !== new URL(process.argv[2]).hostname ||
  deployment.readyState !== 'READY' ||
  deployment.target !== 'production' ||
  deployment.projectId !== VERCEL_PROJECT_ID ||
  deployment.meta?.githubCommitSha !== GITHUB_SHA
) {
  console.error('Production alias does not point to the ready deployment for this release.')
  process.exit(1)
}
JS
# The app is public. The Worker probe passes Access but omits the Worker capability:
# require its JSON 401, not an Access-generated 401. No medicine data is read or written.
app_status=$(curl --silent --show-error --fail --retry 5 --retry-all-errors --retry-delay 2 \
  --connect-timeout 10 --max-time 30 --output /dev/null --write-out '%{http_code}' "$PRODUCTION_APP_URL/")
[[ "$app_status" == 200 ]] || false
worker_status=$(curl --silent --show-error --retry 5 --retry-connrefused --retry-delay 2 \
  --connect-timeout 10 --max-time 30 --output "$worker_response_file" --write-out '%{http_code}' \
  --header "CF-Access-Client-Id: $WORKER_ACCESS_CLIENT_ID" \
  --header "CF-Access-Client-Secret: $WORKER_ACCESS_CLIENT_SECRET" \
  "${MEDICINES_WORKER_URL%/}/medicines")
[[ "$worker_status" == 401 ]] || false
node - "$worker_response_file" <<'JS'
const fs = require('node:fs')
try {
  const body = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'))
  if (body?.error !== 'unauthorized') throw new Error()
} catch {
  console.error('Worker probe did not return the expected unauthorized JSON response.')
  process.exit(1)
}
JS
printf 'Release %s succeeded: %s\n' "$GITHUB_SHA" "$deployment_url"
if [[ -n "${GITHUB_STEP_SUMMARY:-}" ]]; then
  printf 'Release `%s`: migrations, Worker, Vercel and public smoke passed. Deployment: %s\n' "$GITHUB_SHA" "$deployment_url" >> "$GITHUB_STEP_SUMMARY"
fi
