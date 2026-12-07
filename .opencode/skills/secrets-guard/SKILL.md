---
name: secrets-guard
description: Use before staging, committing or pushing changes, and whenever a file may contain credentials, tokens, keys, passwords, cookies, personal data or confidential material. Blocks commits that leak secrets or sensitive information.
---

# Secrets and sensitive information guard

A secret that reaches git history is compromised: assume it is already public and must be
rotated. Prevention at commit time is cheap; removal afterwards is not. The same applies to
personal and confidential information, which cannot be "unpublished" once pushed.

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

4. Scan for personal or confidential information:

   ```bash
   git diff --cached | grep -nEi \
     '\+[0-9]{2,3}[ -]?[0-9]{3}[ -]?[0-9]{3}[ -]?[0-9]{4}|calle |avenida |street |apartment |passport|national id|date of birth|iban|account number|confidential|internal use only|nda'
   ```

Any hit is a stop sign. Open the file, decide, and only continue if the value is clearly a
placeholder (`example`, `changeme`, `<token>`) or a public identifier, never a live secret.

## Sensitive information

Credentials are not the only thing that must never be committed:

- **Personal data**: phone numbers, home address, national ID, passport, date of birth,
  bank or tax identifiers, medical information, family details.
- **Private documents**: full CVs, LinkedIn exports, contracts, offer letters, payslips,
  screenshots or PDFs containing the above.
- **Confidential material**: employer or client names and code under NDA, internal
  documents, customer data, unpublished metrics or incidents.

The public ATS résumé PDF in this repo is an approved exception: it contains no phone
number, no postal address and only the public email. Private material belongs outside the
repository (for this project, in `~/personal-branding-private/`). If a file mixes public
and private content, do not stage it: split or sanitise it first, and ask the owner when
unsure.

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
