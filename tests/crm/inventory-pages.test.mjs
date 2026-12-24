// Tests that the pages follow the CRM's dummy inventory, against a local
// stand-in. Needs a build first: npm run build, then npm run test:crm
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { cpSync, existsSync, readdirSync, rmSync, utimesSync } from "node:fs";
import { mkdtempSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, afterEach, before, beforeEach, test } from "node:test";
import { brochure } from "./fixtures.mjs";
import { ROOT, startSite } from "./site.mjs";

const KEY = randomBytes(24).toString("hex");
const BUILT = path.join(ROOT, ".next/server/app");
const PAGES = {
  "/": "index",
  "/properties": "properties",
  "/enquiry": "enquiry",
};
const OWN = JSON.parse(
  readFileSync(path.join(ROOT, "src/data/hero/properties.json"), "utf8"),
);
const UPDATED_AT = "2026-12-24T08:00:00.000Z";
const PLACEHOLDER = "https://example.com/not-approved";

const item = (number, extra = {}) => ({
  id: `TEST-00${number}`,
  slug: `test-property-${number}`,
  name: `TEST Property ${number}`,
  publishStatus: "published",
  featured: true,
  displayOrder: number,
  featuredImage: `${PLACEHOLDER}.jpg`,
  propertyImage: null,
  gallery: [`${PLACEHOLDER}.jpg`],
  brochurePdf: `${PLACEHOLDER}.pdf`,
  emirate: "dubai",
  community: "meydan",
  bookingStatus: "none",
  status: "off-plan",
  category: "apartment",
  developer: "binghatti",
  startingPrice: 1000000,
  areaSqFt: 650,
  availableUnits: [{ type: "studio", startingPrice: 1000000 }],
  updatedAt: UPDATED_AT,
  ...extra,
});

let server;
let settings;
let backup;
let reply;
let calls = 0;
const sites = [];

const ownFiles = () =>
  readdirSync(BUILT).filter((name) =>
    Object.values(PAGES).includes(name.split(".")[0]),
  );
const list = (properties, extra = {}) => ({
  status: 200,
  body: {
    mode: "dummy-only",
    complete: true,
    asOf: UPDATED_AT,
    properties,
    ...extra,
  },
});

/** Makes the built pages look 10 minutes old, so they are due a refresh. */
function expirePages() {
  const old = new Date(Date.now() - 600_000);
  for (const name of Object.values(PAGES)) {
    utimesSync(path.join(BUILT, `${name}.html`), old, old);
  }
}
async function open(env) {
  expirePages();
  const site = await startSite(env);
  sites.push(site);
  return site;
}
async function read(site, page) {
  const response = await fetch(site.origin + page);
  assert.equal(response.status, 200);
  const html = await response.text();
  assert.ok(!html.includes(KEY), "the key must never reach a page");
  return html;
}
/** The first visit gets the old page and starts the refresh. */
async function refresh(site, page) {
  const callsBefore = calls;
  await read(site, page);
  for (let i = 0; i < 100 && calls === callsBefore; i++) {
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  assert.ok(calls > callsBefore, "the page must ask the CRM again");
  await new Promise((resolve) => setTimeout(resolve, 1500));
  return read(site, page);
}

before(async () => {
  server = createServer((request, response) => {
    calls += 1;
    assert.equal(request.headers.authorization, `Bearer ${KEY}`);
    response.writeHead(reply.status, { "Content-Type": "application/json" });
    response.end(JSON.stringify(reply.body));
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  settings = {
    INVENTORY_TEST_API_URL: `http://127.0.0.1:${server.address().port}`,
    INVENTORY_TEST_API_KEY: KEY,
  };
  // A refresh rewrites the built pages, so put them back afterwards.
  backup = mkdtempSync(path.join(tmpdir(), "afaq-pages-"));
  for (const name of ownFiles()) {
    cpSync(path.join(BUILT, name), path.join(backup, name), {
      recursive: true,
      preserveTimestamps: true,
    });
  }
});
function restore() {
  for (const name of ownFiles()) {
    rmSync(path.join(BUILT, name), { recursive: true });
  }
  cpSync(backup, BUILT, { recursive: true, preserveTimestamps: true });
}
beforeEach(() => {
  calls = 0;
  reply = list([item(2), item(1)]);
});
afterEach(async () => {
  for (const site of sites.splice(0)) {
    const stopped = new Promise((resolve) =>
      site.process.once("exit", resolve),
    );
    site.process.kill();
    await stopped;
    assert.ok(!site.log.includes(KEY), "the key must never be logged");
  }
  restore();
});
after(() => {
  server.close();
  if (existsSync(backup)) rmSync(backup, { recursive: true });
});

for (const page of Object.keys(PAGES)) {
  test(`${page} shows the CRM's properties and none of our own`, async () => {
    const html = await refresh(await open(settings), page);
    assert.ok(html.includes("test-property-1"));
    assert.ok(html.includes("test-property-2"));
    for (const { slug } of OWN) assert.ok(!html.includes(slug), slug);
    assert.ok(
      html.indexOf("test-property-1") < html.indexOf("test-property-2"),
      "in display order",
    );
    assert.ok(!html.includes("not-approved"), "no unapproved addresses");
  });
}

test("the private drafts replace the dummy properties", async () => {
  reply = list([item(1, { publishStatus: "draft", areaSqFt: null })]);
  const site = await open({
    ...settings,
    INVENTORY_DRAFT_API_URL: settings.INVENTORY_TEST_API_URL,
    INVENTORY_DRAFT_API_KEY: KEY,
  });
  for (const page of Object.keys(PAGES)) {
    const html = await refresh(site, page);
    assert.ok(html.includes("test-property-1"), page);
    for (const { slug } of OWN) assert.ok(!html.includes(slug), slug);
  }
  assert.match(site.log, /list: drafts, 1/);
});

test("the live website never asks the CRM", async () => {
  const site = await open({
    ...settings,
    INVENTORY_DRAFT_API_URL: settings.INVENTORY_TEST_API_URL,
    INVENTORY_DRAFT_API_KEY: KEY,
    VERCEL_ENV: "production",
  });
  for (const page of Object.keys(PAGES)) {
    await read(site, page);
    await new Promise((resolve) => setTimeout(resolve, 1000));
    const html = await read(site, page);
    assert.ok(!html.includes("test-property-"));
    assert.ok(html.includes("sobha-central"));
  }
  assert.equal(calls, 0);
});

test("without settings the pages keep our own properties", async () => {
  const site = await open({});
  await read(site, "/properties");
  await new Promise((resolve) => setTimeout(resolve, 1000));
  const html = await read(site, "/properties");
  for (const { slug } of OWN) assert.ok(html.includes(slug), slug);
  assert.equal(calls, 0);
});

test("a property the CRM removes disappears", async () => {
  await refresh(await open(settings), "/properties");
  reply = list([item(1)]);
  const html = await refresh(await open(settings), "/properties");
  assert.ok(html.includes("test-property-1"));
  assert.ok(!html.includes("test-property-2"));
});

test("an empty but complete list shows no properties", async () => {
  reply = list([]);
  const site = await open(settings);
  const html = await refresh(site, "/properties");
  for (const { slug } of OWN) assert.ok(!html.includes(slug), slug);
  await refresh(site, "/");
});

const liveSettings = (env = {}) => ({
  INVENTORY_LIVE_ENABLED: "true",
  INVENTORY_LIVE_API_URL: settings.INVENTORY_TEST_API_URL,
  INVENTORY_LIVE_API_KEY: KEY,
  ...env,
});
const live = (properties, extra) =>
  list(properties, { mode: "production", ...extra });

test("the live feed is used before any test feed", async () => {
  reply = live([item(1)]);
  const site = await open({ ...settings, ...liveSettings() });
  for (const page of Object.keys(PAGES)) {
    const html = await refresh(site, page);
    assert.ok(html.includes("test-property-1"), page);
    for (const { slug } of OWN) assert.ok(!html.includes(slug), slug);
  }
  assert.match(site.log, /list: live, 1/);
});

for (const value of ["", "false", "TRUE", "1"]) {
  test(`the live feed stays off with "${value}"`, async () => {
    const site = await open(
      liveSettings({
        INVENTORY_LIVE_ENABLED: value,
        VERCEL_ENV: "production",
      }),
    );
    await read(site, "/properties");
    await new Promise((resolve) => setTimeout(resolve, 1000));
    const html = await read(site, "/properties");
    assert.ok(html.includes("sobha-central"));
    assert.equal(calls, 0);
    assert.doesNotMatch(site.log, /\[inventory\]/);
  });
}

const liveFaults = {
  "a feed that is switched off": () => ({ status: 503, body: {} }),
  "dummy properties": () => list([item(1)]),
  "an empty list": () => live([]),
  "a draft": () => live([item(1, { publishStatus: "draft" })]),
  "a list that is not complete": () => live([item(1)], { complete: false }),
};
for (const [name, build] of Object.entries(liveFaults)) {
  test(`live, ${name}: the last good page stays`, async () => {
    reply = build();
    const site = await open(liveSettings());
    const html = await refresh(site, "/properties");
    assert.ok(html.includes("sobha-central"));
    assert.ok(!html.includes("test-property-1"));
    assert.match(site.log, /not refreshed: live/);
  });
}

test("live with a wrong setting: the page stays, enquiries still work", async () => {
  const site = await open(
    liveSettings({
      INVENTORY_LIVE_API_KEY: "",
      CRM_INTEGRATION_ENABLED: "true",
    }),
  );
  await read(site, "/properties");
  await new Promise((resolve) => setTimeout(resolve, 1500));
  assert.ok((await read(site, "/properties")).includes("sobha-central"));
  assert.match(site.log, /INVENTORY_LIVE_API_KEY missing/);
  const response = await fetch(`${site.origin}/api/crm/enquiry`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: site.origin },
    body: JSON.stringify(brochure()),
  });
  assert.equal((await response.json()).status, "simulated");
  assert.equal(calls, 0);
});

const faults = {
  "an error": { status: 500, body: { error: "Down" } },
  "a refused key": { status: 401, body: { error: "Not authorized" } },
  "a list that is not complete": list([item(1)], { complete: false }),
  "a draft in the list": list([item(1, { publishStatus: "draft" })]),
};
for (const [name, fault] of Object.entries(faults)) {
  test(`${name}: the last good page stays`, async () => {
    await refresh(await open(settings), "/properties");
    reply = fault;
    const site = await open(settings);
    const html = await refresh(site, "/properties");
    assert.ok(html.includes("test-property-1"));
    assert.ok(html.includes("test-property-2"));
    assert.match(site.log, /\[inventory\] not refreshed/);
  });
}
