#!/usr/bin/env bash
set -euo pipefail

MSG="${1:-Connect live Apps Script API & Netlify config}"
git add -A

if git diff --cached --quiet; then
  echo "No new changes to commit."
else
  git commit -m "$MSG"
fi

BRANCH="$(git rev-parse --abbrev-ref HEAD)"
if git remote get-url origin >/dev/null 2>&1; then
  git push -u origin "$BRANCH"
else
  echo "No 'origin' remote configured yet."
  echo "Run: git remote add origin <YOUR_GITHUB_REPO_URL>"
  echo "Then re-run: ./deploy.sh \"$MSG\""
  exit 1
fi
