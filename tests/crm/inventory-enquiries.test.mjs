// Tests enquiries about properties that only the CRM has, against local
// stand-ins for its inventory and its enquiry endpoint. Needs a build first:
// npm run build, then npm run test:crm
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { createServer } from "node:http";
import { after, before, beforeEach, test } from "node:test";
import { brochure, contact, enquiry } from "./fixtures.mjs";
import { startMockCrm } from "./mock-crm.mjs";
import { startSite } from "./site.mjs";

const KEY = randomBytes(24).toString("hex");
const draft = (number, extra = {}) => ({
  id: `TEST-00${number}`,
  slug: `test-property-${number}`,
  name: `TEST Property ${number}`,
  publishStatus: "draft",
  featured: false,
  displayOrder: number,
  featuredImage: null,
  propertyImage: null,
  gallery: [],
  brochurePdf: null,
  emirate: "dubai",
  community: "new-community",
  communityName: "New Community",
  bookingStatus: "none",
  status: "off-plan",
  category: "townhouse",
  developer: "new-developer",
  developerName: "New Developer",
  startingPrice: 1000000 * number,
  areaSqFt: null,
  availableUnits: [],
  updatedAt: "2026-12-24T08:00:00.000Z",
  ...extra,
});

const sites = [];
let inventory;
let crm;
let drafts;
let isDown;
let calls;
let nextIp = 1;

const open = async (env = {}) => {
  const site = await startSite({
    CRM_INTEGRATION_ENABLED: "true",
    CRM_TEST_MODE: "true",
    CRM_API_URL: crm.url,
    INVENTORY_DRAFT_API_URL: `http://127.0.0.1:${inventory.address().port}`,
    INVENTORY_DRAFT_API_KEY: KEY,
    ...env,
  });
  sites.push(site);
  return site;
};
async function post(site, body) {
  const response = await fetch(`${site.origin}/api/crm/enquiry`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Origin: site.origin,
      "X-Forwarded-For": `198.51.100.${nextIp++}`,
    },
    body: JSON.stringify(body),
  });
  const reply = await response.json();
  const received = crm.received.find(
    (entry) => entry.body.submissionId === body.submissionId,
  );
  return { ...reply, httpStatus: response.status, received: received?.body };
}

before(async () => {
  crm = await startMockCrm();
  inventory = createServer((_, response) => {
    calls += 1;
    response.writeHead(isDown ? 503 : 200, {
      "Content-Type": "application/json",
    });
    response.end(JSON.stringify({ complete: true, properties: drafts }));
  });
  await new Promise((resolve) => inventory.listen(0, "127.0.0.1", resolve));
});
beforeEach(() => {
  drafts = [draft(1), draft(3)];
  isDown = false;
  calls = 0;
});
after(() => {
  for (const site of sites) site.process.kill();
  inventory.close();
  crm.close();
});

test("a brochure request for a property only the CRM has", async () => {
  const site = await open();
  const reply = await post(site, brochure({ propertyId: "TEST-001" }));
  assert.equal(reply.status, "delivered");
  assert.deepEqual(reply.received.property, {
    id: "TEST-001",
    slug: "test-property-1",
    name: "TEST Property 1",
    emirate: "Dubai",
    community: "New Community",
    developer: "New Developer",
    status: "Off Plan",
  });
  assert.ok(!site.log.includes(KEY));
});

test("a property enquiry uses the CRM's property, types and prices", async () => {
  const request = enquiry({ propertySlug: "test-property-3" });
  Object.assign(request.values, {
    propertyType: "townhouse",
    budgetMin: 1000000,
    budgetMax: 3000000,
  });
  const reply = await post(await open(), request);
  assert.equal(reply.status, "delivered");
  assert.equal(reply.received.property.id, "TEST-003");
  assert.equal(reply.received.budget.isFullRange, true);
});

test("new and removed properties are both accepted", async () => {
  const site = await open();
  await post(site, brochure({ propertyId: "TEST-001" }));
  await post(site, contact());
  assert.equal(calls, 1, "the list is kept for a while");

  drafts = [draft(3), draft(4)];
  await new Promise((resolve) => setTimeout(resolve, 10_500));
  const added = await post(site, brochure({ propertyId: "TEST-004" }));
  assert.equal(added.status, "delivered");
  assert.equal(calls, 2);
  // Someone may still have the earlier page open.
  const removed = await post(site, brochure({ propertyId: "TEST-001" }));
  assert.equal(removed.received.property.name, "TEST Property 1");
});

test("enquiries continue when the CRM's list is down", async () => {
  isDown = true;
  const site = await open();
  assert.equal((await post(site, contact())).status, "delivered");
  assert.equal((await post(site, enquiry())).status, "delivered");
  assert.equal((await post(site, brochure())).status, "delivered");
});

test("a property nobody has is refused, without asking each time", async () => {
  const site = await open();
  for (let i = 0; i < 5; i++) {
    const reply = await post(site, brochure({ propertyId: "unknown" }));
    assert.equal(reply.httpStatus, 400);
    assert.deepEqual(reply.fields, ["propertyId"]);
  }
  assert.equal(calls, 1);
});

test("the CRM's list is not read on the live website or when off", async () => {
  const live = await open({ VERCEL_ENV: "production" });
  await post(live, brochure({ propertyId: "TEST-001" }));
  const off = await open({ CRM_INTEGRATION_ENABLED: "" });
  const reply = await post(off, brochure({ propertyId: "TEST-001" }));
  assert.equal(reply.status, "disabled");
  assert.equal(calls, 0);
});
