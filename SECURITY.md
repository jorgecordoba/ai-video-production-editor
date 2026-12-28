# Security Policy

AI Video Studio handles local media and provider credentials. Please
report security issues responsibly.

## Supported versions

Security fixes target the default branch and the latest public release. During
the open-source transition, older local builds are not maintained separately.

## Reporting a vulnerability

Do not open a public issue for vulnerabilities involving credentials, account
access, local file exposure, billing abuse, or hosted API bypasses.

Preferred reporting path:

1. Use [private vulnerability reporting of this fork](https://github.com/jorgecordoba/ai-video-production-editor/security/advisories/new), if it is on.
2. If that page is not available, contact the owner of the fork through
   [their GitHub profile](https://github.com/jorgecordoba) and ask for a private channel.

Do not report problems of this fork to the original project.

Include:

- Affected version or commit.
- Reproduction steps.
- Expected impact.
- Whether credentials, local files, billing, or provider calls are involved.

## Secret handling expectations

- Never commit `.env`, `.env.local`, certificates, private keys, release builds,
  or real provider credentials.
- Treat provider API keys as user-owned secrets.
- Renderer/client variables must never contain server-only secrets.
- The local server (`server/`, `npm run server`) listens on 127.0.0.1 only, for one user. Every request passes `server/guards.ts` (exact `Host` and `Origin`, `Sec-Fetch-Site`, session cookie and key), and every path the folders of `--root`, also after following links. Do not put it behind a proxy or open it to a network.

## Scope

In scope:

- Credential leakage.
- Local file access outside expected project/media flows.
- Unsafe deserialization or command execution paths.

Out of scope:

- Provider model output quality.
- Abuse that requires a compromised local machine.
- Rate limits or quota exhaustion caused only by a user's own provider key.
