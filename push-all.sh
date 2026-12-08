#!/usr/bin/env bash
set -euo pipefail

# Usage:
#   ./push-all.sh ["commit message"] [--force-clasp] [--deploy] [--no-deploy] [--deployment-id <id>]
MSG="Update attendance system"
FORCE_CLASP=false
FORCE_DEPLOY=false
NO_DEPLOY=false
CUSTOM_DEPLOYMENT_ID="${CLASP_DEPLOYMENT_ID:-}"

while [ "$#" -gt 0 ]; do
  case "$1" in
    --force-clasp)
      FORCE_CLASP=true
      ;;
    --deploy)
      FORCE_DEPLOY=true
      ;;
    --no-deploy)
      NO_DEPLOY=true
      ;;
    --deployment-id)
      shift
      if [ "$#" -eq 0 ] || [ -z "${1:-}" ]; then
        echo "Error: --deployment-id requires a value."
        exit 1
      fi
      CUSTOM_DEPLOYMENT_ID="$1"
      ;;
    --deployment-id=*)
      CUSTOM_DEPLOYMENT_ID="${1#*=}"
      ;;
    *)
      MSG="$1"
      ;;
  esac
  shift
done

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$REPO_ROOT"

# Track whether Code.gs or appsscript.json has local changes before committing
CODE_OR_MANIFEST_CHANGED=false
if [ -n "$(git status --porcelain -- Code.gs appsscript.json)" ]; then
  CODE_OR_MANIFEST_CHANGED=true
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
export PNPM_HOME="${PNPM_HOME:-$HOME/.local/share/pnpm}"
export PATH="$HOME/.local/bin:$PNPM_HOME:$PNPM_HOME/bin:$PATH"

if ! command -v clasp >/dev/null 2>&1; then
  echo "@google/clasp is not installed."
  if command -v pnpm >/dev/null 2>&1; then
    echo "Installing @google/clasp globally via pnpm..."
    pnpm_config_global_bin_dir="$HOME/.local/bin" pnpm add -g @google/clasp
  elif command -v npm >/dev/null 2>&1; then
    echo "Installing @google/clasp globally via npm..."
    npm install -g @google/clasp
  else
    echo "Error: Neither pnpm nor npm is installed. Cannot install @google/clasp."
    exit 1
  fi
fi

SHOULD_PUSH=false
if [ "$CODE_OR_MANIFEST_CHANGED" = true ] || [ "$FORCE_CLASP" = true ] || [ "$FORCE_DEPLOY" = true ]; then
  SHOULD_PUSH=true
fi

SHOULD_DEPLOY=false
if [ "$NO_DEPLOY" = false ] && { [ "$FORCE_DEPLOY" = true ] || [ "$CODE_OR_MANIFEST_CHANGED" = true ]; }; then
  SHOULD_DEPLOY=true
fi

if [ "$SHOULD_PUSH" = false ] && [ "$SHOULD_DEPLOY" = false ]; then
  echo "No changes detected in Code.gs or appsscript.json — skipping clasp push/deploy. (Use --force-clasp or --deploy to run anyway.)"
  exit 0
fi

if [ ! -f ".clasp.json" ]; then
  echo ""
  echo "⚠️  .clasp.json not found in $REPO_ROOT."
  echo "Apps Script Script ID link karne ke liye:"
  echo "  1. Google Sheet open karein -> Extensions -> Apps Script -> Project Settings -> Script ID copy karein."
  echo "  2. Run: clasp login --no-localhost"
  echo "  3. Create .clasp.json: {\"scriptId\":\"YOUR_SCRIPT_ID\",\"rootDir\":\".\"}"
  echo "  4. Re-run: ./push-all.sh --force-clasp --deploy"
  exit 1
fi

if ! AUTH_OUT="$(clasp show-authorized-user 2>&1)"; then
  echo "❌ clasp authentication error:"
  echo "$AUTH_OUT"
  echo "Please run 'clasp login --no-localhost' and retry."
  exit 1
fi

echo "==> Pushing Code.gs & appsscript.json via clasp push..."
if ! PUSH_OUT="$(clasp push 2>&1)"; then
  echo "❌ clasp push failed:"
  echo "$PUSH_OUT"
  echo "Check Apps Script API access (https://script.google.com/home/usersettings) and 'clasp login --no-localhost'."
  exit 1
fi
echo "$PUSH_OUT"
echo "✅ clasp push complete."

if [ "$SHOULD_DEPLOY" = false ]; then
  echo "Skipping clasp deploy (--no-deploy passed). Existing Web App deployment unchanged."
  exit 0
fi

resolve_deployment_id() {
  if [ -n "$CUSTOM_DEPLOYMENT_ID" ]; then
    echo "$CUSTOM_DEPLOYMENT_ID"
    return 0
  fi

  if command -v node >/dev/null 2>&1; then
    local from_clasp
    from_clasp="$(node -e "try{const c=JSON.parse(require('fs').readFileSync('.clasp.json','utf8')); if(c.deploymentId) console.log(c.deploymentId);}catch{}" 2>/dev/null || true)"
    if [ -n "$from_clasp" ]; then
      echo "$from_clasp"
      return 0
    fi

    local from_cfg
    from_cfg="$(node -e "try{const s=require('fs').readFileSync('js/config.js','utf8'); const m=s.match(/\/macros\/s\/([^/]+)\/exec/); if(m) console.log(m[1]);}catch{}" 2>/dev/null || true)"
    if [ -n "$from_cfg" ]; then
      echo "$from_cfg"
      return 0
    fi
  fi

  local from_clasp_list
  from_clasp_list="$(clasp deployments 2>/dev/null | grep -E '^\- AKfycb' | grep -v '@HEAD' | tail -n 1 | awk '{print $2}' || true)"
  if [ -n "$from_clasp_list" ]; then
    echo "$from_clasp_list"
    return 0
  fi

  return 1
}

DEPLOYMENT_ID="$(resolve_deployment_id || true)"
if [ -z "$DEPLOYMENT_ID" ]; then
  echo "❌ No Apps Script deployment ID found to update."
  echo "Set CLASP_DEPLOYMENT_ID=<id>, pass --deployment-id <id>, or create an initial deployment in Apps Script UI."
  echo "Run 'clasp deployments' to inspect available deployments."
  exit 1
fi

DEPLOY_DESC="${MSG} ($(date '+%Y-%m-%d %H:%M'))"
echo "==> 3. Updating existing Apps Script Web App deployment ($DEPLOYMENT_ID)..."
if ! DEPLOY_OUT="$(clasp deploy -i "$DEPLOYMENT_ID" -d "$DEPLOY_DESC" 2>&1)"; then
  echo "❌ clasp deploy failed for deployment ID '$DEPLOYMENT_ID':"
  echo "$DEPLOY_OUT"
  echo "Check 'clasp deployments' to verify the deployment ID, or verify 'clasp login --no-localhost' permissions."
  exit 1
fi
echo "$DEPLOY_OUT"
echo "✅ Live Apps Script Web App updated on deployment: $DEPLOYMENT_ID"
