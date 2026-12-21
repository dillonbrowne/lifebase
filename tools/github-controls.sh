#!/usr/bin/env bash
# Run locally from the reviewed tree, never with administrator credentials in CI.
set -euo pipefail
cd "$(dirname "$0")/.."
repo=repos/dillonbrowne/lifebase
mode=${1:---check}
case "$mode" in --check|--apply) ;; *) echo 'Use --check or --apply' >&2; exit 2;; esac
api() { gh api --hostname github.com "$repo$1" "${@:2}"; }
put() { api "$1" -X PUT --silent "${@:2}"; }
verify() {
  echo "Checking ${1:-repository}"
  api "$1" | jq -e "$2" >/dev/null
}
info=$(api '')
jq -e '.owner.id == 32145095 and .full_name == "dillonbrowne/lifebase" and .default_branch == "main" and .permissions.admin' <<< "$info" >/dev/null
private=$(jq -r .private <<< "$info")
if [[ "$mode" == --apply ]]; then
  api '' -X PATCH --silent -F allow_squash_merge=true -F allow_merge_commit=false \
    -F allow_rebase_merge=false -F allow_auto_merge=false \
    -f squash_merge_commit_title=PR_TITLE -f squash_merge_commit_message=PR_BODY
  put /actions/permissions -F enabled=true -f allowed_actions=selected -F sha_pinning_required=true
  put /actions/permissions/selected-actions --input .github/policy/actions.json
  put /actions/permissions/workflow -f default_workflow_permissions=read -F can_approve_pull_request_reviews=false
  put /immutable-releases
  put /vulnerability-alerts
  put /automated-security-fixes
fi
verify '' '.allow_squash_merge and (.allow_merge_commit or .allow_rebase_merge or .allow_auto_merge | not)'
verify /actions/permissions '.enabled and .sha_pinning_required and .allowed_actions == "selected"'
verify /actions/permissions/workflow '.default_workflow_permissions == "read" and .can_approve_pull_request_reviews == false'
api /actions/permissions/selected-actions | jq -e --slurpfile policy .github/policy/actions.json \
  'def sortActions: .patterns_allowed |= sort; sortActions == ($policy[0] | sortActions)' >/dev/null
verify /immutable-releases .enabled
api /vulnerability-alerts --silent
verify /automated-security-fixes '.enabled and (.paused | not)'
rulesets=$(api '/rulesets?per_page=100')
while read -r policy; do
  name=$(jq -r .name <<< "$policy")
  echo "Checking $name"
  id=$(jq -r --arg name "$name" '.[] | select(.name==$name and .source_type=="Repository") | .id' <<< "$rulesets")
  if [[ "$mode" == --apply ]]; then
    if [[ -n "$id" ]]; then
      put "/rulesets/$id" --input - <<< "$policy"
    else
      id=$(api /rulesets -X POST --input - --jq .id <<< "$policy")
    fi
  fi
  test -n "$id"
  api "/rulesets/$id" | jq -e --argjson expected "$policy" '
    .conditions == $expected.conditions and .target == $expected.target and
    .bypass_actors == $expected.bypass_actors and .enforcement == "active" and
    (.rules | contains($expected.rules))' >/dev/null
done < <(jq -c '.[]' .github/policy/rulesets.json)
if [[ "$mode" == --apply ]]; then
  envConfig='{"can_admins_bypass":false,"deployment_branch_policy":{"protected_branches":false,"custom_branch_policies":true}}'
  if [[ "$private" == false ]]; then
    put /actions/permissions/fork-pr-contributor-approval -f approval_policy=all_external_contributors
    put /private-vulnerability-reporting
    api '' -X PATCH --silent --input - <<'JSON'
{"security_and_analysis":{"secret_scanning":{"status":"enabled"},"secret_scanning_push_protection":{"status":"enabled"}}}
JSON
    envConfig=$(jq '.reviewers=[{"type":"User","id":32145095}] | .prevent_self_review=false' <<< "$envConfig")
  fi
fi
for envPath in /environments/release /environments/github-pages; do
  if [[ "$private" == true && "$envPath" == /environments/github-pages ]]; then continue; fi
  if [[ "$mode" == --apply ]]; then
    put "$envPath" --input - <<< "$envConfig"
    if [[ $(api "$envPath/deployment-branch-policies" --jq .total_count) == 0 ]]; then
      api "$envPath/deployment-branch-policies" -X POST --silent -f name=main -f type=branch
    fi
  fi
  verify "$envPath" '.can_admins_bypass == false and .deployment_branch_policy.custom_branch_policies'
  verify "$envPath/deployment-branch-policies" '.total_count == 1 and .branch_policies[0].name == "main" and .branch_policies[0].type == "branch"'
  if [[ "$private" == false ]]; then
    verify "$envPath" 'any(.protection_rules[]; .type == "required_reviewers" and any(.reviewers[]; .type == "User" and .reviewer.id == 32145095))'
  fi
done
if [[ "$private" == true ]]; then
  verify /actions/permissions/fork-pr-workflows-private-repos '(.run_workflows_from_fork_pull_requests or .send_write_tokens_to_workflows or .send_secrets_and_variables) | not'
  echo 'Private checks passed. Publication blocked. Apply the public-only controls at cutover.'
else
  verify /actions/permissions/fork-pr-contributor-approval '.approval_policy == "all_external_contributors"'
  verify /private-vulnerability-reporting .enabled
  verify '' '.security_and_analysis | .secret_scanning.status == "enabled" and .secret_scanning_push_protection.status == "enabled"'
  echo 'Public repository controls passed.'
fi
