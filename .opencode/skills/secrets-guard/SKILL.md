---
name: secrets-guard
description: Use before staging, committing or pushing changes, and whenever a file may contain credentials, tokens, keys, passwords, cookies or private configuration. Blocks commits that leak secrets.
---

# Secrets guard

A secret that reaches git history is compromised: assume it is already public and must be
rotated. Prevention at commit time is cheap; removal afterwards is not.

## Before every commit

1. Review exactly what is staged, not what you think you changed:

   ```bash
   git diff --cached --stat
   git diff --cached
   ```

2. Scan the staged diff for credential patterns:

   ```bash
   git diff --cached | grep -nEi \
     'api[_-]?key|secret|token|password|passwd|private[_-]?key|BEGIN [A-Z ]*PRIVATE KEY|authorization: *bearer|gh[pousr]_[A-Za-z0-9]{20,}|sk-[A-Za-z0-9]{20,}|AKIA[0-9A-Z]{16}|xox[baprs]-'
   ```

3. Check the staged file list against dangerous names:

   ```bash
   git diff --cached --name-only | grep -Ei \
     '\.env|\.npmrc|\.pypirc|\.netrc|id_(rsa|ed25519|ecdsa)|\.pem$|\.p12$|\.pfx$|\.key$|credentials|kubeconfig|service[-_]?account.*\.json$|\.cookie|auth\.json'
   ```

Any hit is a stop sign. Open the file, decide, and only continue if the value is clearly a
placeholder (`example`, `changeme`, `<token>`) or a public identifier, never a live secret.

## Hard rules

- Never commit `.env`, `.env.*`, keys, certificates with private keys, tokens, cookies,
  OAuth credentials, cloud credential files or machine-local configuration.
- Never paste a real secret into a tracked file "temporarily", even in a comment, a test
  fixture, a Markdown example or a commit message.
- Configuration that differs per machine goes in an untracked local file, referenced from a
  tracked `.example` file with placeholder values.
- Access tokens for tools (MCP servers, CLIs) belong in the tool's own credential store or
  environment variables, not in the repository.
- If a file is already tracked and should not be, `git rm --cached <file>` before adding
  `.gitignore`.

## If a secret was committed

1. Stop. Do not amend and force-push on your own; report it first.
2. Rotate/revoke the credential at the provider. This is mandatory even if the commit
   was never pushed: it may have been fetched, cached or mirrored.
3. Remove it from history (`git filter-repo` or revert plus rotation), then coordinate a
   push with the owner.
4. Add the file pattern to `.gitignore`.

## When asked to commit

Run the checks above, report what you found (count of hits, files), and only then commit.
If something looks like a real credential, do not commit it and explain what must be done
instead.
