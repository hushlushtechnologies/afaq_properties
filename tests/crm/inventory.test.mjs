// Tests the Preview-only check of the CRM's dummy inventory API, against a
// local stand-in. Needs a build first: npm run build, then npm run test:crm
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { createServer } from "node:http";
import { after, before, beforeEach, test } from "node:test";
import { startSite } from "./site.mjs";

const KEY = randomBytes(24).toString("hex");
const sites = {};
let server;
let requests = [];
let answer;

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
    answer(response);
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const url = `http://127.0.0.1:${server.address().port}/api/inventory/v1`;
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
  answer = json(200, { items: [] });
});
after(() => {
  for (const site of Object.values(sites)) site.process.kill();
  server.close();
});

test("reads both endpoints with the key and GET only", async () => {
  answer = json(200, { items: [{ id: "dummy-1" }] });
  const { response, body } = await check();
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.equal(body.status, "ok");
  assert.deepEqual(body.results[0].body, { items: [{ id: "dummy-1" }] });
  assert.deepEqual(requests.map(({ url }) => url).sort(), [
    "/api/inventory/v1/changes?updatedSince=2026-12-24T08%3A01%3A00.000Z",
    "/api/inventory/v1/properties",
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
    assert.equal((await check(sites[name])).body.status, "ok");
    assert.deepEqual(requests.map(({ url }) => url).sort(), [
      "/api/inventory/v1/changes?updatedSince=2026-12-24T08%3A01%3A00.000Z",
      "/api/inventory/v1/properties",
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
  reply_too_large: text(200, "x".repeat(200_001)),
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
    assert.ok(!log.includes("dummy-1"));
  }
});
