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
# When the fallback runs: after any failed primary request except a rejected
# key (HTTP 401 or 403). A rejected key is a setup mistake, and answering from
# the other account would hide it. A reply the model declined to give, or one
# cut off before any text, is not retried either: the fallback is the same
# model and would do the same.
#
# Settings, all optional, read when ai_text runs (so .env and one-off
# overrides like `AI_MODEL=claude-haiku-5-5 ./scripts/git-commit.sh` work):
#   AI_MODEL           Anthropic model id
#   AI_FALLBACK_MODEL  OpenRouter model id; empty switches the fallback off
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
#   41  the service rejected the key (HTTP 401 or 403)
#   1   any other failure: transport, a non-JSON reply, an error status or an
#       error object in the body
_ai_post() {
  local label="$1" url="$2" payload="$3"
  shift 3

  local -a header_args=()
  local header
  for header in "$@"; do
    header_args+=(-H "$header")
  done

  # `|| curl_status=$?` keeps a transport failure from tripping the caller's
  # errexit. The -w line carries the HTTP status, so it can be read without
  # --fail (which would throw the error body away). The payload goes in on
  # stdin so a large diff cannot exceed the argument length limit.
  local raw curl_status=0
  raw="$(printf '%s' "$payload" | curl -sS --max-time "$AI_REQUEST_TIMEOUT" "$url" \
    "${header_args[@]}" \
    -H "Content-Type: application/json" \
    -w $'\n__HTTP_STATUS__:%{http_code}' \
    --data-binary @- 2>&1)" || curl_status=$?

  if [[ $curl_status -ne 0 ]]; then
    printf "❌ %s request failed (curl exit code: %s).\n" "$label" "$curl_status" >&2
    printf '%s' "$raw" | head -c 400 >&2
    printf '\n' >&2
    return 1
  fi

  local http_status="${raw##*__HTTP_STATUS__:}"
  local body="${raw%$'\n'__HTTP_STATUS__:*}"

  # A proxy or an outage page can answer with HTML; say so plainly instead of
  # handing it to the extractor.
  if ! printf '%s' "$body" | jq -e . >/dev/null 2>&1; then
    printf "❌ %s returned a non-JSON response (HTTP %s).\n" "$label" "$http_status" >&2
    printf '%s' "$body" | head -c 400 >&2
    printf '\n' >&2
    [[ "$http_status" == "401" || "$http_status" == "403" ]] && return 41
    return 1
  fi

  if [[ ! "$http_status" =~ ^2[0-9][0-9]$ ]] || printf '%s' "$body" | jq -e '.error' >/dev/null 2>&1; then
    # Anthropic puts a name in .error.type; OpenRouter puts a number in
    # .error.code. Either way the message is in .error.message.
    local err_kind err_msg
    err_kind="$(printf '%s' "$body" | jq -r '(.error | objects | (.type // .code)) // "unknown" | tostring')"
    err_msg="$(printf '%s' "$body" | jq -r '(.error | objects | .message) // "" | tostring' | head -c 200)"
    printf "❌ %s error (HTTP %s, %s): %s\n" "$label" "$http_status" "$err_kind" "$err_msg" >&2
    [[ "$http_status" == "401" || "$http_status" == "403" ]] && return 41
    return 1
  fi

  printf '%s' "$body"
}

# _ai_anthropic_text <model> <effort> <system> <user> <max_tokens>
#
# Returns 0 with the reply on stdout, 41 for a rejected key, 43 for a reply
# that carries no usable text (declined, or cut off before any), 1 otherwise.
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
  stop_reason="$(printf '%s' "$body" | jq -r '.stop_reason // ""')"
  text="$(printf '%s' "$body" | jq -r '[.content[]? | select(.type == "text") | .text] | join("")')"

  if [[ "$stop_reason" == "refusal" ]]; then
    printf "❌ Anthropic declined the request (%s).\n" \
      "$(printf '%s' "$body" | jq -r '.stop_details.category // "no category given"')" >&2
    return 43
  fi
  if [[ -z "$text" ]]; then
    printf "❌ Anthropic returned no text (stop reason: %s). If it is max_tokens, raise the output limit.\n" \
      "${stop_reason:-none}" >&2
    return 43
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

  local body rc=0
  body="$(_ai_post "OpenRouter" "https://openrouter.ai/api/v1/chat/completions" "$payload" \
    "Authorization: Bearer ${PERSONAL_OPENROUTER_API_KEY}")" || rc=$?
  [[ $rc -eq 0 ]] || return 1

  local text
  text="$(printf '%s' "$body" | jq -r '.choices[0].message.content | strings')"
  if [[ -z "$text" ]]; then
    printf "❌ OpenRouter returned no text (finish reason: %s).\n" \
      "$(printf '%s' "$body" | jq -r '.choices[0].finish_reason // "none"')" >&2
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
  # `-` rather than `:-`: an explicitly empty value switches the fallback off.
  local fallback_model="${AI_FALLBACK_MODEL-$AI_DEFAULT_FALLBACK_MODEL}"
  local effort="${AI_EFFORT:-$AI_DEFAULT_EFFORT}"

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

  if [[ $rc -eq 41 || $rc -eq 43 || -z "$fallback_model" || -z "${PERSONAL_OPENROUTER_API_KEY:-}" ]]; then
    return 1
  fi

  printf "↪️ Falling back to OpenRouter (model: %s).\n" "$fallback_model" >&2
  text="$(_ai_openrouter_text "$fallback_model" "$effort" "$system_prompt" "$user_prompt" "$max_output_tokens")" || return 1
  printf '%s' "$text"
}
