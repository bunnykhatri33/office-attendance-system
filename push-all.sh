#!/usr/bin/env bash
set -euo pipefail

# Usage: ./push-all.sh ["commit message"] [--force-clasp]
MSG="Update attendance system"
FORCE_CLASP=false

for arg in "$@"; do
  case "$arg" in
    --force-clasp)
      FORCE_CLASP=true
      ;;
    *)
      MSG="$arg"
      ;;
  esac
done

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$REPO_ROOT"

# Track whether Code.gs has local changes before committing
CODE_GS_CHANGED=false
if [ -n "$(git status --porcelain -- Code.gs)" ]; then
  CODE_GS_CHANGED=true
fi

echo "==> 1. Staging changes (excluding .env & secret files)..."
git add -A -- \
  ':!.env' \
  ':!.env.*' \
  ':!.clasprc.json' \
  ':!*credentials*.json' \
  ':!*secret*' \
  ':!*.pem' \
  ':!*.key'

# Extra safety guard: unstage any .env or secret files if previously staged
STAGED_SECRETS="$(git diff --cached --name-only | grep -E '(^|/)\.env($|\.)|\.clasprc\.json|credentials.*\.json|\.(pem|key)$' || true)"
if [ -n "$STAGED_SECRETS" ]; then
  echo "Unstaging sensitive files:"
  echo "$STAGED_SECRETS"
  echo "$STAGED_SECRETS" | xargs -r git reset HEAD --
fi

if git diff --cached --quiet; then
  echo "No new changes to commit."
else
  git commit -m "$MSG"
fi

BRANCH="$(git rev-parse --abbrev-ref HEAD)"
if git remote get-url origin >/dev/null 2>&1; then
  echo "==> Pushing branch '$BRANCH' to GitHub (triggers connected Vercel deployment)..."
  git push -u origin "$BRANCH"
else
  echo "Error: No 'origin' remote configured."
  echo "Run: git remote add origin <YOUR_GITHUB_REPO_URL>"
  exit 1
fi

echo "==> 2. Checking @google/clasp..."
if ! command -v clasp >/dev/null 2>&1; then
  echo "@google/clasp is not installed."
  if command -v npm >/dev/null 2>&1; then
    echo "Installing @google/clasp globally via npm..."
    npm install -g @google/clasp
  elif command -v pnpm >/dev/null 2>&1; then
    echo "Installing @google/clasp globally via pnpm..."
    export PNPM_HOME="${PNPM_HOME:-$HOME/.local/share/pnpm}"
    export PATH="$PNPM_HOME:$PNPM_HOME/bin:$PATH"
    pnpm add -g @google/clasp
  else
    echo "Error: Neither npm nor pnpm is installed. Cannot install @google/clasp."
    exit 1
  fi
fi

if [ "$CODE_GS_CHANGED" = true ] || [ "$FORCE_CLASP" = true ]; then
  if [ ! -f ".clasp.json" ]; then
    echo ""
    echo "⚠️  .clasp.json not found in $REPO_ROOT."
    echo "Code.gs mein changes hain, lekin clasp push ke liye Apps Script ka Script ID chahiye:"
    echo "  1. Google Sheet open karein -> Extensions -> Apps Script."
    echo "  2. Left sidebar mein 'Project Settings' (gear icon) par click karein."
    echo "  3. 'IDs' section se 'Script ID' copy karein (Note: Web App deployment URL wala ID nahi, Project Settings wala Script ID)."
    echo "  4. Login & link karein:"
    echo "       clasp login"
    echo "       echo '{\"scriptId\":\"YOUR_SCRIPT_ID\",\"rootDir\":\".\"}' > .clasp.json"
    echo "     (Aur optional: .claspignore mein frontend files exclude karein taaki sirf Code.gs push ho)"
    echo "  5. Phir run karein: ./push-all.sh --force-clasp"
    exit 0
  fi

  echo "==> Pushing Code.gs via clasp push..."
  clasp push
  echo "✅ clasp push complete. Agar Web App version update karni ho toh 'clasp deploy' ya Apps Script UI se New version deploy karein."
else
  echo "No changes detected in Code.gs — skipping clasp push. (Use --force-clasp to push anyway.)"
fi
