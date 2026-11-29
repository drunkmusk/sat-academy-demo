#!/usr/bin/env bash
# Locks down the GitHub repository: main cannot be deleted or force-pushed, every change goes through a pull request with passing checks,
# release tags cannot be moved or deleted. Run it ONCE after the repository exists:
#   scripts/github/protect.sh drunkmusk/sat-academy-demo           (shows what it would do)
#   scripts/github/protect.sh drunkmusk/sat-academy-demo --apply   (does it)
# Needs: gh logged in as the repository owner. Rulesets on PRIVATE repositories need a paid GitHub plan (Pro or better).
set -euo pipefail
REPO="${1:?usage: protect.sh OWNER/REPO [--apply]}"; APPLY="${2:-}"
run() { if [ "$APPLY" = "--apply" ]; then "$@"; else echo "[dry run] $*"; fi; }

MAIN_RULESET=$(cat <<JSON
{
  "name": "protect-main", "target": "branch", "enforcement": "active",
  "conditions": { "ref_name": { "include": ["~DEFAULT_BRANCH"], "exclude": [] } },
  "bypass_actors": [],
  "rules": [
    { "type": "deletion" },
    { "type": "non_fast_forward" },
    { "type": "required_linear_history" },
    { "type": "pull_request", "parameters": { "required_approving_review_count": 0, "dismiss_stale_reviews_on_push": true, "require_code_owner_review": false, "require_last_push_approval": false, "required_review_thread_resolution": true } },
    { "type": "required_status_checks", "parameters": { "strict_required_status_checks_policy": true, "required_status_checks": [
      { "context": "frontend" }, { "context": "backend" }, { "context": "Full stack runtime" },
      { "context": "Secret scan (gitleaks)" }, { "context": "Code scan (Semgrep)" }, { "context": "Vulnerable libraries (Trivy)" } ] } }
  ]
}
JSON
)
TAG_RULESET=$(cat <<JSON
{
  "name": "protect-release-tags", "target": "tag", "enforcement": "active",
  "conditions": { "ref_name": { "include": ["refs/tags/v*"], "exclude": [] } },
  "bypass_actors": [],
  "rules": [ { "type": "deletion" }, { "type": "non_fast_forward" }, { "type": "update" } ]
}
JSON
)
echo "$MAIN_RULESET" | run gh api -X POST "repos/$REPO/rulesets" --input -
echo "$TAG_RULESET"  | run gh api -X POST "repos/$REPO/rulesets" --input -

# merge style, clean-up, no wiki or projects
run gh api -X PATCH "repos/$REPO" -F delete_branch_on_merge=true -F allow_squash_merge=true -F allow_merge_commit=false -F allow_rebase_merge=false -F has_wiki=false -F has_projects=false
# alerts and automatic fixes for vulnerable libraries (free)
run gh api -X PUT "repos/$REPO/vulnerability-alerts"
run gh api -X PUT "repos/$REPO/automated-security-fixes"
# only workflows from this repository, actions pinned to GitHub-owned or verified creators; fork PRs cannot read secrets
run gh api -X PUT "repos/$REPO/actions/permissions" -F enabled=true -f allowed_actions=selected
run gh api -X PUT "repos/$REPO/actions/permissions/selected-actions" -F github_owned_allowed=true -F verified_allowed=true
run gh api -X PUT "repos/$REPO/actions/permissions/workflow" -f default_workflow_permissions=read -F can_approve_pull_request_reviews=false
echo "Done. Next: configure the 'production' environment (with a required reviewer when supported by your GitHub plan) in Settings > Environments."
