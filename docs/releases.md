# Release Fuzzy Tab Search with GitHub Actions

## Try a build without store credentials

Once [the workflow](../.github/workflows/extension.yml) is on `main`, open **Actions → Extension CI → Run workflow**. Select `main`, keep **packages-only**, leave the version blank and start the run. [GitHub shows the manual trigger on the default branch.](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/manually-run-a-workflow)

Open **Check and package Firefox and Chrome**. Expand **Run checks and build the three ZIPs** and find the test count. Then return to the run summary. Both store jobs should be skipped. Under **Artifacts**, download the three files.

| Filename ending | What to look for                                                                          |
| --------------- | ----------------------------------------------------------------------------------------- |
| `-chrome.zip`   | The Chrome Web Store upload. Open `manifest.json` and find `background.service_worker`.   |
| `-firefox.zip`  | The Firefox Add-ons upload. Find `background.scripts` and the Firefox ID instead.         |
| `-source.zip`   | The matching source for Mozilla reviewers. Open `README.md` for the rebuild instructions. |

The difference between the two manifests comes from [webpack.config.js](../webpack.config.js). Each download is already the ZIP for that destination. [Mozilla requires source for webpack builds.](https://extensionworkshop.com/documentation/publish/source-code-submission/)

## Read the YAML from top to bottom

1. **`on`** decides when GitHub starts a run. Pull requests test the proposed change. A push to `main` also saves the ZIPs. `workflow_dispatch` adds the manual button and the store and version fields.
2. **`jobs`** defines the work. Each job gets its own Ubuntu machine, called a runner. **`steps`** run in order on that machine. A failed check stops the build.
3. **`uses`** calls an existing action. For example, `actions/checkout` puts the repository on the runner. The long value after `@` pins an exact commit. **`with`** supplies options to that action.
4. **`run`** executes a shell command. Follow `pnpm run release` into [package.json](../package.json). It runs formatting checks, type checks, tests, both builds and Firefox lint, then [packs the ZIPs](../scripts/release.mjs). The next step tests that build in headless Firefox.
5. **`needs: build`** makes each store job wait for a successful build. **`if`** selects the store only for a manual submission from `main`. The store jobs download the checked [artifacts](https://docs.github.com/en/actions/concepts/workflows-and-actions/workflow-artifacts) because they run on fresh machines.
6. **`environment`** selects that store's credentials and approval rules. Only the submission step receives the credentials. **`concurrency`** allows one active submission per store.

For a small exercise, create a branch and insert this step just after the step that runs `pnpm run release`. Align the dash with the other steps.

```yaml
- name: Show the packages
  run: ls -lh release/*/
```

Open a pull request and find the filenames in its logs. Why are the ZIPs missing from the run summary? Look at the `if` conditions on the three save steps. [GitHub's workflow guide](https://docs.github.com/en/actions/get-started/understand-github-actions) explains the same pieces with another example.

## Connect the existing store listings once

Under **Repository Settings → Environments**, create `chrome` and `firefox`. For each, choose **Selected branches and tags** and add a branch rule for `main`. Add a required reviewer if you want an approval before a submission. Configure the following values inside their respective [GitHub environments](https://docs.github.com/en/actions/concepts/workflows-and-actions/deployment-environments). Keep credentials out of commits, chat and workflow inputs.

| Environment | Where to add the values | Names                                                              |
| ----------- | ----------------------- | ------------------------------------------------------------------ |
| `chrome`    | Environment variables   | `CHROME_PUBLISHER_ID`, `CHROME_EXTENSION_ID`                       |
| `chrome`    | Environment secrets     | `CHROME_CLIENT_ID`, `CHROME_CLIENT_SECRET`, `CHROME_REFRESH_TOKEN` |
| `firefox`   | Environment secrets     | `WEB_EXT_API_KEY`, `WEB_EXT_API_SECRET`                            |

### Chrome Web Store

1. In the [Developer Dashboard](https://chrome.google.com/webstore/devconsole), find the publisher ID under **Publisher → Settings**. The extension ID is the last identifier in the public listing URL.
2. For a single publisher, use [Google Auth Platform's Personal mode](https://support.google.com/cloud/answer/15544987) with the publisher account. Create a **Web application** client and enable the Chrome Web Store API in the same project. Only the account that created the app can grant access. [Personal mode avoids the seven-day expiry for test users.](https://support.google.com/cloud/answer/15549945)
3. For initial setup or reauthorization, use [Google's authorization code flow](https://developers.google.com/identity/protocols/oauth2/web-server) with a registered loopback callback and a local listener. Request offline access with `access_type=offline`, `prompt=consent` and the scope `https://www.googleapis.com/auth/chromewebstore`. Exchange the code directly with Google. Keep the client secret and tokens out of URLs and logs.
4. Use the refresh token to obtain a new access token. Check the expected item and version with [`fetchStatus`](https://developer.chrome.com/docs/webstore/using-api). Save the client ID, client secret and refresh token together in the `chrome` environment.

The workflow exchanges the refresh token for a short-lived access token on each submission. The local listener is only needed during authorization. The Google permission covers the publisher's store items, so keep the environment restricted to trusted releases.

### Firefox Add-ons (AMO)

Sign in as the add-on developer and [generate Mozilla API credentials](https://addons.mozilla.org/developers/addon/api/key/). Put the JWT issuer in `WEB_EXT_API_KEY` and the JWT secret in `WEB_EXT_API_SECRET`. Confirm the existing listing uses the ID in [src/manifest.json](../src/manifest.json). Keep that ID even if the GitHub account name changes.

## Submit an update

1. Check both developer dashboards. While Firefox is awaiting review, choose **chrome** for any Chrome-only update. Choose **packages-only** to rehearse without contacting either store.
2. For a new release, increase `version` in both `package.json` and `src/manifest.json` to the same unused version. Merge to `main`. Check the build and update the store disclosures, screenshots or listing copy if the feature set changed. [Listing notes](../store/LISTING.md) and the [privacy policy](../PRIVACY.md) are in this repository.
3. Open **Actions → Extension CI → Run workflow** on `main`. Choose **chrome**, **firefox** or **both** and type the exact version without a leading `v`. These choices submit live updates. Approve the deployment if you configured a reviewer.
4. Check the store dashboards for the review outcome. [Chrome publishes after approval](https://developer.chrome.com/docs/webstore/using-api#publish-an-item). The Firefox job attaches the corresponding source and finishes without waiting for Mozilla's decision.

[The submission script](../scripts/submit.mjs) stops if [Mozilla reports an unreviewed version](https://mozilla.github.io/addons-server/topics/api/addons.html#version-list) or Chrome has a pending review, staged release or ongoing upload. The two jobs run independently. If only one fails, check its dashboard before retrying that store alone. A request may have reached the store even if the job failed. If Mozilla accepted the version but the source upload failed, [attach the matching source ZIP to that version](https://extensionworkshop.com/documentation/publish/source-code-submission/#how-to-upload-source-code).
