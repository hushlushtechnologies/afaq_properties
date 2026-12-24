// Tests the Preview-only comparison of the CRM's private drafts with the
// website's own properties, against a local stand-in. Needs a build first:
// npm run build, then npm run test:crm
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { after, before, beforeEach, test } from "node:test";
import { startSite } from "./site.mjs";

const KEY = randomBytes(24).toString("hex");
const read = (name) =>
  JSON.parse(
    readFileSync(
      new URL(`../../src/data/hero/${name}.json`, import.meta.url),
      "utf8",
    ),
  );
const absolute = (path) =>
  path ? new URL(path, "https://www.afaqalmanzilproperties.com").href : null;
const nameOf = (list, slug) => list.find((item) => item.slug === slug).name;
const communities = read("community");
const developers = read("developers");

/** The website's own properties, as the CRM should return them. */
const drafts = read("properties").map((property) => ({
  ...property,
  publishStatus: "draft",
  featuredImage: absolute(property.featuredImage),
  propertyImage: absolute(property.propertyImage),
  gallery: property.gallery.map(absolute),
  brochurePdf: absolute(property.brochurePdf),
  areaSqFt: property.areaSqFt || null,
  availableUnits: property.availableUnits ?? [],
  communityName: nameOf(communities, property.community),
  developerName: nameOf(developers, property.developer),
  updatedAt: "2026-12-24T08:00:00.000Z",
}));

const sites = {};
let server;
let requests = [];
let reply;

const list = (properties, extra = {}) => ({
  status: 200,
  body: { mode: "preview", revision: 1, complete: true, properties, ...extra },
});
async function check(site = sites.preview, name = "drafts") {
  const response = await fetch(`${site.origin}/api/inventory/${name}`);
  const text = await response.text();
  assert.ok(!text.includes(KEY), "the key must never be returned");
  return { response, body: text && JSON.parse(text) };
}

before(async () => {
  server = createServer((request, response) => {
    requests.push(request);
    response.writeHead(reply.status, { "Content-Type": "application/json" });
    response.end(JSON.stringify(reply.body));
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const settings = {
    INVENTORY_DRAFT_API_URL: `http://127.0.0.1:${server.address().port}`,
    INVENTORY_DRAFT_API_KEY: KEY,
  };
  const environments = {
    preview: settings,
    production: { ...settings, VERCEL_ENV: "production" },
    noKey: { ...settings, INVENTORY_DRAFT_API_KEY: "" },
    live: {
      INVENTORY_LIVE_API_URL: settings.INVENTORY_DRAFT_API_URL,
      INVENTORY_LIVE_API_KEY: KEY,
    },
  };
  await Promise.all(
    Object.entries(environments).map(async ([name, env]) => {
      sites[name] = await startSite(env);
    }),
  );
});
beforeEach(() => {
  requests = [];
  reply = list(drafts);
});
after(() => {
  for (const site of Object.values(sites)) site.process.kill();
  server.close();
});

test("the same properties give no differences", async () => {
  const { response, body } = await check();
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.deepEqual(body, {
    status: "same",
    crmCount: drafts.length,
    websiteCount: drafts.length,
    missingInCrm: [],
    onlyInCrm: [],
    differences: [],
  });
  assert.equal(requests.length, 1);
  assert.equal(requests[0].method, "GET");
  assert.equal(requests[0].url, "/api/inventory/v2/preview/drafts");
  assert.equal(requests[0].headers.authorization, `Bearer ${KEY}`);
});

test("lists every difference", async () => {
  const [first, second, ...others] = drafts;
  reply = list([
    { ...first, startingPrice: 5, developerName: "Someone else" },
    ...others,
    { ...second, id: "new", slug: "new-property" },
  ]);
  const { body } = await check();
  assert.equal(body.status, "different");
  assert.deepEqual(body.missingInCrm, [second.id]);
  assert.deepEqual(body.onlyInCrm, ["new"]);
  assert.deepEqual(
    body.differences.map(({ id, field, crm }) => [id, field, crm]),
    [
      [first.id, "startingPrice", 5],
      [first.id, "developerName", "Someone else"],
    ],
  );
});

test("compares the published list too, without switching it on", async () => {
  reply = list(
    drafts.map((item) => ({ ...item, publishStatus: "published" })),
    { mode: "production", asOf: "2026-12-24T08:00:00.000Z" },
  );
  assert.equal((await check(sites.live, "live")).body.status, "same");
  assert.equal(requests[0].url, "/api/inventory/v2/properties");

  reply = { status: 503, body: { error: "Unavailable" } };
  assert.equal((await check(sites.live, "live")).body.crmStatus, 503);
});

test("does not exist on the live website", async () => {
  for (const name of ["drafts", "live"]) {
    const { response } = await check(sites.production, name);
    assert.equal(response.status, 404);
  }
  assert.equal(requests.length, 0);
});

test("names a missing setting and sends nothing", async () => {
  const { response, body } = await check(sites.noKey);
  assert.equal(response.status, 503);
  assert.deepEqual(body.problems, [
    { setting: "INVENTORY_DRAFT_API_KEY", problem: "missing" },
  ]);
  assert.equal(requests.length, 0);
});

test("shows the CRM's answer when it refuses", async () => {
  reply = { status: 401, body: { error: "Not authorized" } };
  const { body } = await check();
  assert.equal(body.problem, "refused");
  assert.equal(body.crmStatus, 401);
  assert.deepEqual(body.reply, { error: "Not authorized" });
});

const wrong = {
  "a published property": () =>
    list([{ ...drafts[0], publishStatus: "published" }]),
  "a list that is not complete": () => list(drafts, { complete: false }),
};
for (const [name, build] of Object.entries(wrong)) {
  test(`reports ${name}`, async () => {
    reply = build();
    const { body } = await check();
    assert.equal(body.problem, "wrong_format");
    assert.equal(body.formatProblems.length, 1);
  });
}

test("the key and the drafts are never logged", () => {
  for (const { log } of Object.values(sites)) {
    assert.ok(!log.includes(KEY));
    assert.ok(!log.includes(drafts[0].slug));
  }
});
