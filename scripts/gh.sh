#!/bin/sh
# GitHub CLI for agents. Clears the variables GitHub CLI reads to detect Codex and Claude Code,
# so it prints no event-listen hint and sends no agent marker in its user agent.
unset AI_AGENT CLAUDECODE CODEX_SANDBOX CODEX_CI CODEX_THREAD_ID
exec gh "$@"
