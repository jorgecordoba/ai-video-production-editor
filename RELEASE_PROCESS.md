# Release process

A release is the source at a version tag; there are no installers.

1. Write `docs/release-notes/ai-video-studio-X.Y.Z.md` and push it to `main`.
2. Run the "Fork Release" workflow in GitHub Actions with the version `X.Y.Z`.

It runs every check, and only then creates the tag `vX.Y.Z` and the release with those notes.
