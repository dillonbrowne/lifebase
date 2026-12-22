# The only optional jobs are named here. A skipped, failed or missing plan
# cannot authorize a shorter gate, even if the job produced an output.
. as $jobs |
$jobs.plan.outputs.scope as $scope |
($scope == "full" or ($scope == "site" and env.GITHUB_EVENT_NAME == "pull_request")) and
all(["plan","studio","quality","security","site","codeql","tests","components","observability","images"][];
  . as $name | $jobs | has($name)
) and
all($jobs | keys[];
  . as $name |
  $jobs[$name].result == (
    if ($name == "codeql" and env.PRIVATE == "true") or
       ($scope == "site" and (["tests","components","observability","images"] | index($name)) != null)
    then "skipped" else "success" end
  )
)
