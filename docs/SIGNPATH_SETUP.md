# SignPath Foundation Setup Guide (Windows Code Signing)

This repository includes a GitHub Actions workflow ([`.github/workflows/release-windows.yml`](../.github/workflows/release-windows.yml)) that builds the Windows executable (`mochi-pet.exe`) and MSI installer (`*.msi`) on `windows-latest` and signs them through **SignPath Foundation** (free for public open-source projects).

Signing **both** the inner `mochi-pet.exe` and the `.msi` installer allows the app to pass Windows **Smart App Control** while keeping Smart App Control turned **On**.

---

## 1. Prerequisites & Initial Release

SignPath Foundation requires your repository to be **public**, use an **OSI-approved license**, have a **Code Signing Policy**, and already have a **published release**:

1. Ensure `rezastd/mochi-pet-tauri` is **Public** on GitHub and enable **MFA** on your GitHub account.
2. Commit and push [`LICENSE`](../LICENSE), [`CODE_SIGNING_POLICY.md`](../CODE_SIGNING_POLICY.md), [`README.md`](../README.md), [`docs/SIGNPATH_SETUP.md`](./SIGNPATH_SETUP.md), and [`.github/workflows/release-windows.yml`](../.github/workflows/release-windows.yml).
3. Push an initial version tag (before enabling SignPath) so GitHub Actions creates an initial release:
   ```bash
   git tag v0.1.0
   git push origin v0.1.0
   ```
   *(Because `SIGNPATH_ENABLED` is not `'true'` yet, the `release-unsigned` job publishes the initial GitHub Release automatically.)*

---

## 2. Apply to SignPath Foundation

1. Submit an open-source application at **[https://signpath.org/open-source](https://signpath.org/open-source)**.
2. Reference these files in your application:
   - Repository: `https://github.com/rezastd/mochi-pet-tauri`
   - License: `LICENSE` (MIT)
   - Code Signing Policy: `CODE_SIGNING_POLICY.md`
   - Initial Release: `https://github.com/rezastd/mochi-pet-tauri/releases/tag/v0.1.0`

---

## 3. Configure SignPath After Approval

1. Install the **SignPath GitHub App** on `rezastd/mochi-pet-tauri` (required by `signpath/github-action-submit-signing-request@v3`).
2. In your SignPath organization, create a Project (e.g. slug `mochi-pet-tauri`) and Signing Policies (e.g. `release-signing` with manual approval, and optionally `test-signing`).
3. Create/update the **Artifact Configuration** in SignPath using this XML so SignPath deep-signs both the standalone `mochi-pet.exe` and the `.exe` inside `*.msi` before signing the `.msi` container itself:

```xml
<artifact-configuration xmlns="http://signpath.io/artifact-configuration/v1">
  <zip-file>
    <pe-file path="mochi-pet.exe">
      <authenticode-sign/>
    </pe-file>
    <msi-file path="*.msi">
      <pe-file path="**/*.exe">
        <authenticode-sign/>
      </pe-file>
      <authenticode-sign/>
    </msi-file>
  </zip-file>
</artifact-configuration>
```

---

## 4. Configure GitHub Repository Secrets & Variables

In GitHub: **Settings → Secrets and variables → Actions**:

### Secrets
- `SIGNPATH_API_TOKEN` — API token from your SignPath CI/service user.
- `SIGNPATH_ORGANIZATION_ID` — Organization UUID from SignPath organization settings.

### Variables
- `SIGNPATH_ENABLED` = `true`
- `SIGNPATH_PROJECT_SLUG` = `mochi-pet-tauri` *(or your chosen SignPath project slug)*
- `SIGNPATH_SIGNING_POLICY_SLUG` = `release-signing` *(default signing policy slug)*

---

## 5. Run a Signed Build

- **Manual test run:** Go to **Actions → Release Windows → Run workflow** (optionally pass `test-signing` in `signing_policy`). Download the `signed-windows-release` workflow artifact once approved.
- **Tagged release:** Push a tag like `v0.1.1`:
  ```bash
  git tag v0.1.1
  git push origin v0.1.1
  ```
  Approve the pending signing request in the SignPath dashboard; GitHub Actions will automatically attach the signed `.msi` and `mochi-pet.exe` to the GitHub Release.
