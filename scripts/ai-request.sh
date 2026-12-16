# shellcheck shell=bash
# Shared model request helper. Source this file to get ai_text(), the one
# function every script in this repo uses to ask a model for text.
#
# Primary: the Anthropic Messages API, with PERSONAL_ANTHROPIC_API_KEY.
# Fallback: OpenRouter, with PERSONAL_OPENROUTER_API_KEY, asking for the same
# model through a second account. The fallback is optional: without its key, or
# with an empty AI_FALLBACK_MODEL, a failed primary request is just a failure.
#
# The key names carry a PERSONAL_ prefix on purpose. This repo must not pick up
# a work key that happens to be exported in the shell under a standard name
# (ANTHROPIC_API_KEY, OPENROUTER_API_KEY), so it never reads those.
#
# When the fallback runs: only when the primary request could not be served
# for a reason that is not this repo's mistake. That is a transport failure or
# timeout, HTTP 402 (billing), 408, 429 (rate or spend limit) and any 5xx.
# Every other failure is final: a rejected key, an unknown model or a rejected
# request is a setup mistake, and answering from the other account would hide
# it. A reply the model declined to give, or one cut off by the output limit,
# is final too: the fallback is the same model and would do the same.
#
# Settings, all optional, read when ai_text runs (so .env and one-off
# overrides like `AI_MODEL=claude-haiku-5-5 ./scripts/git-commit.sh` work):
#   AI_MODEL           Anthropic model id
#   AI_FALLBACK_MODEL  OpenRouter model id; empty switches the fallback off.
#                      When AI_MODEL is changed and this is not, there is no
#                      fallback, so a reply never comes from another model.
#   AI_EFFORT          low, medium or high
# The tasks under prompts/ do not use these defaults: each pins its own values
# in task.json and scripts/ai-task.sh passes them in.
#
# Requires: jq and curl.

AI_DEFAULT_MODEL="claude-sonnet-5-5"
AI_DEFAULT_FALLBACK_MODEL="anthropic/claude-sonnet-5.5"
AI_DEFAULT_EFFORT="low"

# Seconds before a request is given up on. One limit for both services.
AI_REQUEST_TIMEOUT="${AI_REQUEST_TIMEOUT:-120}"

# _ai_post <label> <url> <payload> <header>...
#
# POSTs a JSON payload and prints the response body on stdout. Diagnostics go
# to stderr. Returns:
#   0   success
#   42  a failure the fallback may cover: transport or timeout, HTTP 402, 408,
#       429 or 5xx
#   1   any other failure: a non-JSON reply, another error status, or an
#       error object in the body
_ai_post() {
  local label="$1" url="$2" payload="$3"
  shift 3

  # Headers go in a file and curl's own messages to another, both in a
  # directory only this user can read. A key on the command line would show in
  # the process list, and a warning mixed into the body would break parsing.
  local tmp
  tmp="$(mktemp -d)" || return 1
  printf '%s\n' "$@" "Content-Type: application/json" >"${tmp}/headers"

  # -q: ignore ~/.curlrc, which could add output or change the request.
  # `|| curl_status=$?` keeps a transport failure from tripping the caller's
  # errexit. The -w line carries the HTTP status, so it can be read without
  # --fail (which would throw the error body away). The payload goes in on
  # stdin so a large diff cannot exceed the argument length limit.
  local raw curl_status=0 curl_stderr
  raw="$(printf '%s' "$payload" | curl -q -sS --max-time "$AI_REQUEST_TIMEOUT" "$url" \
    -H "@${tmp}/headers" \
    -w $'\n__HTTP_STATUS__:%{http_code}' \
    --data-binary @- 2>"${tmp}/stderr")" || curl_status=$?
  curl_stderr="$(head -c 400 "${tmp}/stderr" 2>/dev/null || true)"
  rm -rf "$tmp"

  if [[ $curl_status -ne 0 ]]; then
    printf "❌ %s request failed (curl exit code: %s).\n%s\n" "$label" "$curl_status" "$curl_stderr" >&2
    return 42
  fi

  local http_status="${raw##*__HTTP_STATUS__:}"
  local body="${raw%$'\n'__HTTP_STATUS__:*}"

  local failure=1
  if [[ "$http_status" =~ ^(402|408|429|5[0-9][0-9])$ ]]; then
    failure=42
  fi

  # A proxy or an outage page can answer with HTML, and only an object is a
  # reply either service sends; say so plainly instead of handing anything
  # else to the extractor.
  if ! printf '%s' "$body" | jq -e 'type == "object"' >/dev/null 2>&1; then
    printf "❌ %s returned something other than a JSON object (HTTP %s).\n" "$label" "$http_status" >&2
    printf '%s' "$body" | head -c 400 >&2
    printf '\n' >&2
    return "$failure"
  fi

  if [[ ! "$http_status" =~ ^2[0-9][0-9]$ ]] || printf '%s' "$body" | jq -e '.error' >/dev/null 2>&1; then
    # Anthropic puts a name in .error.type; OpenRouter puts a number in
    # .error.code. The message is in .error.message, or .error is the message.
    local err_kind err_msg
    err_kind="$(printf '%s' "$body" | jq -r '(.error | objects | (.type // .code)) // "unknown" | tostring')"
    err_msg="$(printf '%s' "$body" | jq -r '(.error | if type == "object" then .message else . end) // "" | tostring' | head -c 200)"
    printf "❌ %s error (HTTP %s, %s): %s\n" "$label" "$http_status" "$err_kind" "$err_msg" >&2
    return "$failure"
  fi

  printf '%s' "$body"
}

# _ai_anthropic_text <model> <effort> <system> <user> <max_tokens>
#
# Returns 0 with the reply on stdout, 42 for a failure the fallback may cover
# (see _ai_post), 1 for any other.
_ai_anthropic_text() {
  local model="$1" effort="$2" system="$3" user="$4" max_tokens="$5"

  # Thinking is on by default for the current models and its tokens count
  # towards max_tokens, so the limit has to leave room for it. No sampling
  # parameters: the current models reject non-default values.
  local payload
  payload="$(jq -n \
    --arg model "$model" \
    --arg effort "$effort" \
    --arg system "$system" \
    --arg user "$user" \
    --arg max_tokens "$max_tokens" \
    '{
      model: $model,
      max_tokens: ($max_tokens | tonumber),
      system: $system,
      messages: [ { role: "user", content: $user } ],
      output_config: { effort: $effort }
    }')" || return 1

  local body rc=0
  body="$(_ai_post "Anthropic" "https://api.anthropic.com/v1/messages" "$payload" \
    "x-api-key: ${PERSONAL_ANTHROPIC_API_KEY}" \
    "anthropic-version: 2026-10-21")" || rc=$?
  [[ $rc -eq 0 ]] || return "$rc"

  local stop_reason text
  stop_reason="$(printf '%s' "$body" | jq -r '.stop_reason // "" | tostring')"
  text="$(printf '%s' "$body" | jq -r '[.content | arrays | .[] | objects | select(.type == "text") | .text] | join("")')"

  if [[ "$stop_reason" == "refusal" ]]; then
    printf "❌ Anthropic declined the request (%s).\n" \
      "$(printf '%s' "$body" | jq -r '(.stop_details | objects | .category) // "no category given"')" >&2
    return 1
  fi
  # A reply cut off by the limit is not a usable title or description.
  if [[ "$stop_reason" == "max_tokens" ]]; then
    printf "❌ Anthropic stopped at the output limit of %s tokens; raise the limit.\n" "$max_tokens" >&2
    return 1
  fi
  if [[ -z "$text" ]]; then
    printf "❌ Anthropic returned no text (stop reason: %s).\n" "${stop_reason:-none}" >&2
    return 1
  fi

  printf '%s' "$text"
}

# _ai_openrouter_text <model> <effort> <system> <user> <max_tokens>
_ai_openrouter_text() {
  local model="$1" effort="$2" system="$3" user="$4" max_tokens="$5"

  local payload
  payload="$(jq -n \
    --arg model "$model" \
    --arg effort "$effort" \
    --arg system "$system" \
    --arg user "$user" \
    --arg max_tokens "$max_tokens" \
    '{
      model: $model,
      max_completion_tokens: ($max_tokens | tonumber),
      reasoning: { effort: $effort },
      messages: [
        { role: "system", content: $system },
        { role: "user", content: $user }
      ]
    }')" || return 1

  local body
  body="$(_ai_post "OpenRouter" "https://openrouter.ai/api/v1/chat/completions" "$payload" \
    "Authorization: Bearer ${PERSONAL_OPENROUTER_API_KEY}")" || return 1

  # OpenRouter can answer 200 and report the upstream failure on the choice.
  local choice_error finish_reason text
  choice_error="$(printf '%s' "$body" | jq -r '(.choices | arrays | .[0] | objects | .error | objects | .message) // "" | tostring' | head -c 200)"
  finish_reason="$(printf '%s' "$body" | jq -r '(.choices | arrays | .[0] | objects | .finish_reason) // "" | tostring')"
  text="$(printf '%s' "$body" | jq -r '.choices | arrays | .[0] | objects | .message | objects | .content | strings')"

  if [[ -n "$choice_error" ]]; then
    printf "❌ OpenRouter error from the model provider: %s\n" "$choice_error" >&2
    return 1
  fi
  if [[ "$finish_reason" == "length" ]]; then
    printf "❌ OpenRouter stopped at the output limit of %s tokens; raise the limit.\n" "$max_tokens" >&2
    return 1
  fi
  if [[ -z "$text" ]]; then
    printf "❌ OpenRouter returned no text (finish reason: %s).\n" "${finish_reason:-none}" >&2
    return 1
  fi

  printf '%s' "$text"
}

# ai_text <system_prompt> <user_prompt> <max_output_tokens>
#
# Prints the model's reply on stdout. On failure it prints a diagnostic to
# stderr and returns 1; callers decide whether to exit or carry on without.
ai_text() {
  local system_prompt="$1" user_prompt="$2" max_output_tokens="${3:-}"

  local model="${AI_MODEL:-$AI_DEFAULT_MODEL}"
  local effort="${AI_EFFORT:-$AI_DEFAULT_EFFORT}"

  # An AI_FALLBACK_MODEL that is set, even to nothing, is used as it is. The
  # default applies only to the default model: there is no way to know what
  # OpenRouter calls a model picked by hand.
  local fallback_model=""
  if [[ -n "${AI_FALLBACK_MODEL+set}" ]]; then
    fallback_model="$AI_FALLBACK_MODEL"
  elif [[ "$model" == "$AI_DEFAULT_MODEL" ]]; then
    fallback_model="$AI_DEFAULT_FALLBACK_MODEL"
  fi

  if [[ ! "$max_output_tokens" =~ ^[1-9][0-9]*$ ]]; then
    printf "❌ ai_text: max_output_tokens must be a positive integer.\n" >&2
    return 1
  fi
  if [[ ! "$effort" =~ ^(low|medium|high)$ ]]; then
    printf "❌ ai_text: AI_EFFORT must be low, medium or high.\n" >&2
    return 1
  fi
  if [[ -z "${PERSONAL_ANTHROPIC_API_KEY:-}" ]]; then
    printf "❌ PERSONAL_ANTHROPIC_API_KEY is not set.\n" >&2
    return 1
  fi

  local text rc=0
  text="$(_ai_anthropic_text "$model" "$effort" "$system_prompt" "$user_prompt" "$max_output_tokens")" || rc=$?
  if [[ $rc -eq 0 ]]; then
    printf '%s' "$text"
    return 0
  fi

  if [[ $rc -ne 42 || -z "$fallback_model" || -z "${PERSONAL_OPENROUTER_API_KEY:-}" ]]; then
    return 1
  fi

  printf "↪️ Falling back to OpenRouter (model: %s).\n" "$fallback_model" >&2
  text="$(_ai_openrouter_text "$fallback_model" "$effort" "$system_prompt" "$user_prompt" "$max_output_tokens")" || return 1
  printf '%s' "$text"
}
