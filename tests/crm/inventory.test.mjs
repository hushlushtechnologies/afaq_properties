// Tests the Preview-only check of the CRM's dummy inventory API, against a
// local stand-in. Needs a build first: npm run build, then npm run test:crm
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { after, before, beforeEach, test } from "node:test";
import { startSite } from "./site.mjs";

const KEY = randomBytes(24).toString("hex");
const sites = {};
let server;
let requests = [];
let answer;

const UPDATED_AT = "2026-12-24T08:00:00.000Z";
const absolute = (path) => path && new URL(path, "https://example.com").href;
/** The website's own properties, as the CRM will have to return them. */
const websiteProperties = JSON.parse(
  readFileSync(
    new URL("../../src/data/hero/properties.json", import.meta.url),
    "utf8",
  ),
).map((property) => ({
  ...property,
  featuredImage: absolute(property.featuredImage) || null,
  propertyImage: absolute(property.propertyImage) || null,
  gallery: property.gallery.map(absolute),
  brochurePdf: absolute(property.brochurePdf) || null,
  // Eight have no unit list. The CRM documents a list, so empty.
  availableUnits: property.availableUnits ?? [],
  updatedAt: UPDATED_AT,
}));
const REMOVED = {
  id: "TEST-004",
  slug: "test-removed",
  publishStatus: "draft",
  updatedAt: UPDATED_AT,
};
/** Answers both endpoints in the v2 format. */
const inventory =
  (properties, extra = {}) =>
  (response, url) =>
    json(200, {
      mode: "dummy-only",
      asOf: UPDATED_AT,
      ...(url.includes("/changes")
        ? { properties: [], removed: [REMOVED] }
        : { complete: true, properties }),
      ...extra,
    })(response);

const json = (status, body) => (response) => {
  response.writeHead(status, { "Content-Type": "application/json" });
  response.end(JSON.stringify(body));
};
const text =
  (status, body, headers = {}) =>
  (response) => {
    response.writeHead(status, headers);
    response.end(body);
  };
async function check(site = sites.preview) {
  const response = await fetch(`${site.origin}/api/inventory/test`);
  const body = await response.text();
  assert.ok(!body.includes(KEY), "the key must never be returned");
  return { response, body: body && JSON.parse(body) };
}

before(async () => {
  server = createServer((request, response) => {
    requests.push(request);
    answer(response, request.url);
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const url = `http://127.0.0.1:${server.address().port}/api/inventory/v2`;
  const settings = {
    INVENTORY_TEST_API_URL: url,
    INVENTORY_TEST_API_KEY: KEY,
  };
  const environments = {
    preview: settings,
    production: { ...settings, VERCEL_ENV: "production" },
    noKey: { ...settings, INVENTORY_TEST_API_KEY: "" },
    shortKey: { ...settings, INVENTORY_TEST_API_KEY: "short-value" },
    linkAsKey: {
      ...settings,
      INVENTORY_TEST_API_KEY: "https://example.com/one-time-link",
    },
    quotedKey: { ...settings, INVENTORY_TEST_API_KEY: `"${KEY}"` },
    badUrl: { ...settings, INVENTORY_TEST_API_URL: "not an address" },
    exampleLink: {
      ...settings,
      INVENTORY_TEST_API_URL: `${url}/changes?updatedSince=2026-12-24`,
    },
    hostOnly: { ...settings, INVENTORY_TEST_API_URL: new URL(url).origin },
    // On Vercel, only an encrypted address may receive the key.
    plainHttp: { ...settings, VERCEL_ENV: "preview" },
  };
  await Promise.all(
    Object.entries(environments).map(async ([name, env]) => {
      sites[name] = await startSite(env);
    }),
  );
});
beforeEach(() => {
  requests = [];
  answer = inventory(websiteProperties);
});
after(() => {
  for (const site of Object.values(sites)) site.process.kill();
  server.close();
});

test("reads both endpoints with the key and GET only", async () => {
  const { response, body } = await check();
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.equal(body.status, "ok");
  assert.deepEqual(body.results[0].body.properties, websiteProperties);
  assert.deepEqual(body.results[1].body.removed, [REMOVED]);
  assert.deepEqual(requests.map(({ url }) => url).sort(), [
    "/api/inventory/v2/changes?updatedSince=2026-12-24T08%3A01%3A00.000Z",
    "/api/inventory/v2/properties",
  ]);
  for (const { method, headers } of requests) {
    assert.equal(method, "GET");
    assert.equal(headers.authorization, `Bearer ${KEY}`);
    // The CRM refuses anything that looks like a browser.
    for (const name of Object.keys(headers)) {
      assert.doesNotMatch(name, /^(sec-|origin$|referer$|cookie$)/);
    }
  }
});

for (const name of ["exampleLink", "hostOnly"])
  test(`${name}: uses the documented path`, async () => {
    const { body } = await check(sites[name]);
    assert.equal(body.status, "ok");
    assert.deepEqual(requests.map(({ url }) => url).sort(), [
      "/api/inventory/v2/changes?updatedSince=2026-12-24T08%3A01%3A00.000Z",
      "/api/inventory/v2/properties",
    ]);
  });

test("does not exist on the live website", async () => {
  assert.equal((await check(sites.production)).response.status, 404);
  assert.equal(requests.length, 0);
});

const URL_NAME = "INVENTORY_TEST_API_URL";
const KEY_NAME = "INVENTORY_TEST_API_KEY";
const wrongSettings = {
  noKey: [KEY_NAME, "missing"],
  shortKey: [KEY_NAME, "too_short"],
  linkAsKey: [KEY_NAME, "is_a_link"],
  quotedKey: [KEY_NAME, "has_quotes_or_brackets"],
  badUrl: [URL_NAME, "not_a_web_address"],
  plainHttp: [URL_NAME, "not_https"],
};
for (const [name, [setting, problem]] of Object.entries(wrongSettings)) {
  test(`${name}: names the setting and sends nothing`, async () => {
    const { response, body } = await check(sites[name]);
    assert.equal(response.status, 503);
    assert.deepEqual(body, {
      status: "error",
      code: "not_configured",
      problems: [{ setting, problem }],
    });
    assert.equal(requests.length, 0);
  });
}

const failures = {
  refused: json(401, { error: "Not authorized" }),
  cloudflare_1010: text(403, "error code: 1010"),
  not_json: text(200, "<html>Sign in</html>"),
  reply_too_large: text(200, "x".repeat(2_000_001)),
  unreachable: (response) => response.destroy(),
};
for (const [problem, reply] of Object.entries(failures)) {
  test(`reports ${problem}`, async () => {
    answer = reply;
    const { body } = await check();
    assert.equal(body.status, "error");
    assert.deepEqual(
      body.results.map((result) => result.problem),
      [problem, problem],
    );
  });
}

const [first, second] = websiteProperties;
const wrongFormats = {
  "a draft": [{ ...first, publishStatus: "draft" }],
  "a missing developer": [{ ...first, developer: undefined }],
  "a price with decimals": [{ ...first, startingPrice: 10.5 }],
  "an image that is not https": [{ ...first, gallery: ["http://a.test/1"] }],
  "a duplicate id": [first, { ...second, id: first.id }],
  "a duplicate slug": [first, { ...second, slug: first.slug }],
};
for (const [name, properties] of Object.entries(wrongFormats)) {
  test(`reports ${name}`, async () => {
    answer = inventory(properties);
    const [result] = (await check()).body.results;
    assert.equal(result.problem, "wrong_format");
    assert.equal(result.formatProblems.length, 1);
  });
}

test("reports a list that is not complete", async () => {
  answer = inventory(websiteProperties, { complete: false });
  const [result] = (await check()).body.results;
  assert.match(result.formatProblems[0], /^complete:/);
});

test("does not follow a redirect with the key", async () => {
  answer = text(302, "", { Location: "/elsewhere" });
  assert.equal((await check()).body.status, "error");
  assert.ok(requests.every(({ url }) => !url.includes("elsewhere")));
});

test("hides a reply that repeats the key", async () => {
  answer = json(200, { received: KEY });
  const { body } = await check();
  assert.equal(body.results[0].problem, "reply_contains_the_key");
});

test("the key and the inventory are never logged", () => {
  for (const { log } of Object.values(sites)) {
    assert.ok(!log.includes(KEY));
    assert.ok(!log.includes(websiteProperties[0].slug));
  }
});
