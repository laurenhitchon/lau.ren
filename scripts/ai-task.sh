# shellcheck shell=bash
# Runs a model task that is defined as files. Source this file to get
# ai_task_run(), which the AI workflows and the eval runner
# (scripts/ai-eval.mjs) both call, so an eval exercises the same code path a
# pull request does.
#
# A task is a folder under prompts/:
#   task.json   model, fallbackModel, effort, maxOutputTokens and output
#               (see ai_task_run)
#   system.md   the system prompt
#   user.md     the user prompt
# Both prompts may hold {{name}} placeholders, filled from the name=value
# arguments of ai_task_run.
#
# The model, the fallback model and the effort are pinned in task.json, beside
# the prompt they were evaluated with. A task deliberately ignores AI_MODEL,
# AI_FALLBACK_MODEL and AI_EFFORT from the environment: they change only in a
# pull request, where the eval runs.
#
# Requires: jq, curl, and a non-empty PERSONAL_ANTHROPIC_API_KEY in the
# environment. PERSONAL_OPENROUTER_API_KEY is optional; see ai-request.sh.

AI_TASK_LIB_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

# Where task folders live. The eval workflow points this at the pull request's
# copy of prompts/ while the scripts themselves stay on the base commit.
AI_TASKS_DIR="${AI_TASKS_DIR:-${AI_TASK_LIB_DIR}/../prompts}"

# ai_task_render <template_file> [name=value ...]
#
# Prints the template with every {{name}} replaced by its value. Trailing
# newlines are dropped. All placeholders are replaced in one pass, so a value
# that itself contains {{name}} (a diff of a prompt file, say) is left as it
# is. A placeholder with no value is an error, not an empty string, and so is
# anything else in double braces, such as {{ name }} or a misspelt name.
ai_task_render() {
  local template_file="$1"
  shift

  local -a jq_args=()
  local pair
  for pair in "$@"; do
    if [[ "$pair" != *=* ]]; then
      printf "❌ ai_task_render: expected name=value, got: %s\n" "${pair:0:40}" >&2
      return 1
    fi
    jq_args+=(--arg "${pair%%=*}" "${pair#*=}")
  done

  # ${arr[@]+...}: an empty array is "unbound" under `set -u` on bash < 4.4.
  jq -Rrs ${jq_args[@]+"${jq_args[@]}"} '
    sub("\n+$"; "")
    | gsub("\\{\\{(?<name>[^{}]*)\\}\\}";
        $ARGS.named[.name] // error("no value for {{" + .name + "}}"))
  ' "$template_file"
}

# ai_first_line
#
# Reads text on stdin and prints its first non-blank line, without backticks,
# double quotes or edge spaces. Models sometimes wrap a one-line answer in a
# code fence or quotes.
ai_first_line() {
  tr -d '`"' | sed 's/^[[:space:]]*//; s/[[:space:]]*$//' | awk 'NF && !done { print; done = 1 }'
}

# ai_task_run <task> [name=value ...]
#
# Loads prompts/<task>, sends one request and prints the result on stdout.
# task.json fields, all required:
#   model            Anthropic model id, such as claude-sonnet-5-5
#   fallbackModel    OpenRouter model id in vendor/model form, or null for no
#                    fallback
#   effort           "low", "medium" or "high"
#   maxOutputTokens  positive integer
#   output           "text" (the reply as is) or "first-line" (ai_first_line)
# Returns 1 with a diagnostic on stderr for a missing or invalid task, a
# placeholder without a value, or a failed request.
ai_task_run() {
  local task="$1"
  shift

  if [[ ! "$task" =~ ^[a-z0-9][a-z0-9-]*$ ]]; then
    printf "❌ Invalid task name: %s\n" "${task:0:40}" >&2
    return 1
  fi

  local dir="${AI_TASKS_DIR}/${task}"
  local file
  # A link could point a prompt at any file the job can read. The eval reads
  # task folders from a pull request, so links are refused outright.
  if [[ -L "$dir" ]]; then
    printf "❌ Task '%s' is a symbolic link.\n" "$task" >&2
    return 1
  fi
  for file in task.json system.md user.md; do
    if [[ -L "${dir}/${file}" ]]; then
      printf "❌ Task '%s' has a symbolic link for %s.\n" "$task" "$file" >&2
      return 1
    fi
    if [[ ! -f "${dir}/${file}" ]]; then
      printf "❌ Task '%s' has no %s in %s\n" "$task" "$file" "$dir" >&2
      return 1
    fi
  done

  # \A and \z, not ^ and $: $ also matches before a final newline, and a
  # value with a newline in it would shift the lines read below.
  # One line per field, in a fixed order. `fallbackModel: null` prints as
  # "none", which is turned into "no fallback" below.
  local settings
  settings="$(jq -er '
    if (has("fallbackModel") | not) then
      error("fallbackModel is required; use null for no fallback")
    elif (.model | type) != "string" or (.model | test("\\A[a-z0-9][a-z0-9.-]*\\z") | not) then
      error("model must be an Anthropic model id")
    elif (.fallbackModel | type) != "null" and ((.fallbackModel | type) != "string" or (.fallbackModel | test("\\A[a-z0-9][a-z0-9.-]*/[a-z0-9][a-z0-9.:-]*\\z") | not)) then
      error("fallbackModel must be null or a vendor/model string")
    elif .effort != "low" and .effort != "medium" and .effort != "high" then
      error("effort must be \"low\", \"medium\" or \"high\"")
    elif (.maxOutputTokens | type) != "number" or .maxOutputTokens < 1 or .maxOutputTokens != (.maxOutputTokens | floor) then
      error("maxOutputTokens must be a positive integer")
    elif .output != "text" and .output != "first-line" then
      error("output must be \"text\" or \"first-line\"")
    else
      .model, (.fallbackModel // "none"), .effort, (.maxOutputTokens | floor), .output
    end
  ' "${dir}/task.json")" || {
    printf "❌ Task '%s' has an invalid task.json.\n" "$task" >&2
    return 1
  }

  local model fallback_model effort max_output_tokens output
  {
    IFS= read -r model
    IFS= read -r fallback_model
    IFS= read -r effort
    IFS= read -r max_output_tokens
    IFS= read -r output
  } <<<"$settings"

  local system user
  system="$(ai_task_render "${dir}/system.md" "$@")" || return 1
  user="$(ai_task_render "${dir}/user.md" "$@")" || return 1

  [[ "$fallback_model" == "none" ]] && fallback_model=""

  # shellcheck source=./ai-request.sh
  source "${AI_TASK_LIB_DIR}/ai-request.sh"

  # The pins go in as per-call variables, so nothing in the environment can
  # change which model answers a task.
  local raw
  raw="$(AI_MODEL="$model" AI_FALLBACK_MODEL="$fallback_model" AI_EFFORT="$effort" \
    ai_text "$system" "$user" "$max_output_tokens")" || return 1

  if [[ "$output" == "first-line" ]]; then
    printf '%s\n' "$raw" | ai_first_line
  else
    printf '%s' "$raw"
  fi
}
