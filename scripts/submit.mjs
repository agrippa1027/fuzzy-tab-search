import { access, readFile } from "node:fs/promises";
import { setTimeout as delay } from "node:timers/promises";
import pkg from "../package.json" with { type: "json" };
import manifest from "../src/manifest.json" with { type: "json" };

// Each store job receives archives from the build job in the same run.
const prefix = `packages/${pkg.name}-${pkg.version}`;

function required(env, key) {
  if (!env[key]) throw Error(`Missing ${key} in the GitHub environment`);
  return env[key];
}

async function request(label, url, options) {
  const response = await fetch(url, { ...options, redirect: "error" });
  if (!response.ok) {
    // Never print credentials or an OAuth response in the Actions log.
    throw Error(
      `${label} failed (HTTP ${response.status}). Check the developer dashboard.`,
    );
  }
  return response.json();
}

export async function submitChrome(env, zip, wait = delay) {
  const publisher = required(env, "CHROME_PUBLISHER_ID");
  const extension = required(env, "CHROME_EXTENSION_ID");
  const { access_token } = await request(
    "Google OAuth",
    "https://oauth2.googleapis.com/token",
    {
      method: "POST",
      body: new URLSearchParams({
        grant_type: "refresh_token",
        client_id: required(env, "CHROME_CLIENT_ID"),
        client_secret: required(env, "CHROME_CLIENT_SECRET"),
        refresh_token: required(env, "CHROME_REFRESH_TOKEN"),
      }),
    },
  );
  if (!access_token) throw Error("Google did not return an access token");

  const api = "https://chromewebstore.googleapis.com";
  const item = `/v2/publishers/${encodeURIComponent(publisher)}/items/${encodeURIComponent(extension)}`;
  const headers = { Authorization: `Bearer ${access_token}` };
  const status = () =>
    request("Chrome status", api + item + ":fetchStatus", { headers });
  const current = await status();
  const state = current.submittedItemRevisionStatus?.state;
  if (
    state === "PENDING_REVIEW" ||
    state === "STAGED" ||
    current.lastAsyncUploadState === "IN_PROGRESS"
  ) {
    throw Error("Chrome already has an upload or submission in progress");
  }
  const channels = current.publishedItemRevisionStatus?.distributionChannels;
  if (channels?.some(({ crxVersion }) => crxVersion === pkg.version))
    throw Error(`Chrome ${pkg.version} is already published`);

  const upload = await request(
    "Chrome upload",
    api + "/upload" + item + ":upload",
    {
      method: "POST",
      headers: { ...headers, "Content-Type": "application/zip" },
      body: zip,
    },
  );
  let result = upload.uploadState;
  for (let attempt = 0; result === "IN_PROGRESS" && attempt < 30; attempt++) {
    await wait(10000);
    result = (await status()).lastAsyncUploadState;
  }
  if (result !== "SUCCEEDED")
    throw Error(`Check the Chrome upload (${result}) before submitting`);
  if (upload.crxVersion && upload.crxVersion !== pkg.version)
    throw Error(
      `Chrome received ${upload.crxVersion}, expected ${pkg.version}`,
    );

  const submission = await request(
    "Chrome submission",
    api + item + ":publish",
    {
      method: "POST",
      headers,
    },
  );
  if (
    !["PENDING_REVIEW", "STAGED", "PUBLISHED", "PUBLISHED_TO_TESTERS"].includes(
      submission.state,
    )
  ) {
    throw Error(`Unexpected Chrome submission state: ${submission.state}`);
  }
  console.log("Chrome submission state:", submission.state);
}

export async function submitFirefox(env, zip, source) {
  const { JwtApiAuth, signAddon } = await import("web-ext/util/submit-addon");
  const apiKey = required(env, "WEB_EXT_API_KEY");
  const apiSecret = required(env, "WEB_EXT_API_SECRET");
  const id = manifest.browser_specific_settings.gecko.id;
  const amoBaseUrl = "https://addons.mozilla.org/api/v5/";
  const auth = new JwtApiAuth({ apiKey, apiSecret });
  await access(source);

  // The default public version list hides submissions awaiting review.
  for (let page = 1; ; page++) {
    const versions = await request(
      "Firefox versions",
      `${amoBaseUrl}addons/addon/${encodeURIComponent(id)}/versions/?filter=all_without_unlisted&page=${page}`,
      { headers: { Authorization: await auth.getAuthHeader() } },
    );
    for (const { file, version } of versions.results) {
      if (file.status === "unreviewed")
        throw Error(`Firefox ${version} is awaiting review`);
      if (!["public", "disabled"].includes(file.status))
        throw Error(`Check the review status of Firefox ${version} in AMO`);
      if (version === pkg.version)
        throw Error(`Firefox ${version} was already submitted`);
    }
    if (!versions.next) break;
  }

  // Use web-ext's ZIP submission API so the checked package goes to AMO unchanged.
  await signAddon({
    apiKey,
    apiSecret,
    amoBaseUrl,
    id,
    channel: "listed",
    xpiPath: zip,
    submissionSource: source,
    savedUploadUuidPath: zip + ".upload-uuid",
    approvalCheckTimeout: 0,
  });
  console.log("Submitted Firefox package and reviewer source to Mozilla.");
}

if (import.meta.main) {
  const store = process.argv[2];
  if (store === "chrome") {
    await submitChrome(process.env, await readFile(prefix + "-chrome.zip"));
  } else if (store === "firefox") {
    await submitFirefox(
      process.env,
      prefix + "-firefox.zip",
      prefix + "-source.zip",
    );
  } else {
    throw Error("Choose chrome or firefox");
  }
}
