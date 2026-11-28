# Code Signing Policy

Free code signing provided by [SignPath.io](https://signpath.io/), certificate by [SignPath Foundation](https://signpath.org/).

## Team Roles and Responsibilities

All source code changes for **Mochi Pet** (`rezastd/mochi-pet-tauri`) are tracked in GitHub version control:

- **Committers and Authors:** `@rezastd` (project maintainer). External contributions are accepted only via GitHub Pull Requests.
- **Reviewers:** `@rezastd`. Every external Pull Request is manually reviewed for security, correctness, and licensing compliance before merging into `main`.
- **Approvers:** `@rezastd`. All accounts with commit, review, or signing approval privileges enforce Multi-Factor Authentication (MFA).

## Build and Signing Process

- All signed release builds run exclusively on clean **GitHub-hosted runners** (`windows-latest`) from tagged commits (`v*`) or manually dispatched workflow runs via [.github/workflows/release-windows.yml](.github/workflows/release-windows.yml).
- Production release signatures require **manual approval** in the SignPath dashboard by an authorized Approver before signed artifacts are published.

## Scope of Signed Artifacts

- **Covered artifacts:** The Windows executable (`mochi-pet.exe`) and Windows MSI installer (`Mochi Pet_*.msi`, including embedded application binaries) built by the official GitHub Actions release workflow.
- **Excluded artifacts:** Third-party runtime dependencies (such as Microsoft Edge WebView2 or optional Python server packages) and local developer/unsigned test builds.

## Privacy Policy

- **Mochi Pet** is a local-first desktop companion application and does **not** collect, track, or transmit analytics or telemetry.
- API keys configured by the user (such as LLM or Tavily search keys) are stored locally using OS-native credential protection (Windows DPAPI / macOS Keychain) and are never uploaded to project maintainers.
- External network requests are made **only** when explicitly configured or triggered by the user (e.g., querying user-selected LLM endpoints, running user-initiated web search/page fetch, checking weather, or synthesizing speech).
