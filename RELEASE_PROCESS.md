# Release process

A release is the source at a version tag; there are no installers.

1. Set `version` in `package.json` and `package-lock.json` to `X.Y.Z` (Settings → About and the agents show it), write `docs/release-notes/ai-video-studio-X.Y.Z.md`, and push both to `main`.
2. Run the "Fork Release" workflow in GitHub Actions with the version `X.Y.Z`.

It stops when `package.json` has another version. It runs the checks of CI (types, tests, the built app in Chrome, the files for DaVinci Resolve, the Docker image) and the repository check, and only then creates the tag `vX.Y.Z` and the release with those notes.
