# CodeQL may label a high-severity security result as a SARIF warning.
# Inspect rule metadata in both single-language and multi-language reports.
if (.runs | length) == 0 then error("Empty CodeQL report") else
  [.runs[] |
    (reduce (.tool.driver.rules[]?, .tool.extensions[]?.rules[]?) as $rule
      ({}; .[$rule.id] = $rule.properties["security-severity"])) as $scores |
    .results[] |
    select(.level == "error" or (($scores[.ruleId] // 0) | tonumber) >= 7) |
    .ruleId
  ] |
  if length == 0 then true else error("Blocking CodeQL results: \(join(", "))") end
end
