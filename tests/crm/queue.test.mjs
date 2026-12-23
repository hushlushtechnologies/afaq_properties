// Tests the queue, /api/crm/pending and /api/crm/ack with a local stand-in
// database. Needs a build first: npm run build, then npm run test:crm
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { after, before, beforeEach, describe, test } from "node:test";
import { brochure, contact, enquiry, withValues } from "./fixtures.mjs";
import { startMockUpstash } from "./mock-upstash.mjs";
import { ROOT, startSite } from "./site.mjs";

// New random values on every run. None of them exist anywhere else.
const API_KEY = randomBytes(32).toString("hex");
const TEST_API_KEY = randomBytes(32).toString("hex");
const ENCRYPTION_KEY = randomBytes(32).toString("hex");
const STORE_TOKEN = randomBytes(16).toString("hex");
const PENDING = "crm:test:pending";
const DAY = 24 * 60 * 60 * 1000;

let store;
let settings;
const sites = {};
let nextIp = 1;
const ip = () => `198.18.${nextIp >> 8}.${nextIp++ & 255}`;

async function submit(body, site = sites.queue) {
  const response = await fetch(`${site.origin}/api/crm/enquiry`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Origin: site.origin,
      "X-Forwarded-For": ip(),
    },
    body: JSON.stringify(body),
  });
  return { status: response.status, body: await response.json() };
}

async function call(
  route,
  { site = sites.queue, key = API_KEY, headers = {}, ...init } = {},
) {
  const response = await fetch(`${site.origin}/api/crm/${route}`, {
    ...init,
    headers: {
      "X-Forwarded-For": ip(),
      ...(key && { Authorization: `Bearer ${key}` }),
      ...headers,
    },
  });
  return {
    status: response.status,
    headers: response.headers,
    body: await response.json().catch(() => null),
  };
}

const pending = async (query = "", options) => call(`pending${query}`, options);
const ack = (submissionIds, options) =>
  call("ack", {
    method: "POST",
    body: JSON.stringify({ submissionIds }),
    ...options,
    headers: { "Content-Type": "application/json", ...options?.headers },
  });
const pendingIds = async (query) =>
  (await pending(query)).body.items.map((item) => item.submissionId);

async function queue(request) {
  assert.deepEqual(await submit(request), {
    status: 200,
    body: { status: "queued" },
  });
  return request.submissionId;
}

before(async () => {
  store = await startMockUpstash(STORE_TOKEN);
  settings = {
    CRM_INTEGRATION_ENABLED: "true",
    CRM_TEST_MODE: "true",
    CRM_API_KEY: API_KEY,
    CRM_TEST_API_KEY: TEST_API_KEY,
    CRM_QUEUE_ENCRYPTION_KEY: ENCRYPTION_KEY,
    UPSTASH_REDIS_REST_URL: store.url,
    UPSTASH_REDIS_REST_TOKEN: STORE_TOKEN,
  };
  const environments = {
    queue: {},
    second: {},
    disabled: { CRM_INTEGRATION_ENABLED: "false" },
    // Every mix of switches that must not open the live queue.
    live: { CRM_TEST_MODE: "false", CRM_LIVE_ENQUIRIES: "true" },
    livePreview: {
      CRM_TEST_MODE: "false",
      CRM_LIVE_ENQUIRIES: "true",
      VERCEL_ENV: "preview",
    },
    productionTest: { CRM_LIVE_ENQUIRIES: "true", VERCEL_ENV: "production" },
    liveOff: {
      CRM_INTEGRATION_ENABLED: "false",
      CRM_TEST_MODE: "false",
      CRM_LIVE_ENQUIRIES: "true",
      VERCEL_ENV: "production",
    },
    livePush: {
      CRM_TEST_MODE: "false",
      CRM_LIVE_ENQUIRIES: "true",
      CRM_API_URL: "https://crm.invalid/leads",
      VERCEL_ENV: "production",
    },
    // Production settings in place, real enquiries not approved yet.
    liveCheck: { CRM_TEST_MODE: "false", VERCEL_ENV: "production" },
    liveTypo: {
      CRM_TEST_MODE: "false",
      CRM_LIVE_ENQUIRIES: "TRUE",
      VERCEL_ENV: "production",
    },
    liveOpen: {
      CRM_TEST_MODE: "false",
      CRM_LIVE_ENQUIRIES: "true",
      VERCEL_ENV: "production",
    },
    liveNoTest: {
      CRM_TEST_MODE: "false",
      CRM_LIVE_ENQUIRIES: "true",
      CRM_TEST_API_KEY: "",
      VERCEL_ENV: "production",
    },
    weakTestKey: {
      CRM_TEST_MODE: "false",
      CRM_TEST_API_KEY: "short",
      VERCEL_ENV: "production",
    },
    sharedKey: {
      CRM_TEST_MODE: "false",
      CRM_TEST_API_KEY: API_KEY.toUpperCase(),
      VERCEL_ENV: "production",
    },
    previewReal: { CRM_LIVE_ENQUIRIES: "true", VERCEL_ENV: "preview" },
    production: { VERCEL_ENV: "production" },
    productionOff: {
      CRM_INTEGRATION_ENABLED: "false",
      VERCEL_ENV: "production",
    },
    remote: { UPSTASH_REDIS_REST_URL: "https://queue.invalid" },
    weakKey: { CRM_API_KEY: "short" },
    sameKeys: { CRM_API_KEY: ENCRYPTION_KEY },
  };
  await Promise.all(
    Object.entries(environments).map(async ([name, env]) => {
      sites[name] = await startSite({ ...settings, ...env });
    }),
  );
});

beforeEach(() => {
  store.values.clear();
  store.sets.clear();
  store.setFailing(false);
});

after(() => {
  for (const site of Object.values(sites)) site.process.kill();
  store?.close();
});

describe("the CRM's canonical format", () => {
  const person = (name, email, phone) => ({ name, email, phone });

  test("contact form", async () => {
    const id = await queue(contact());
    const reply = await pending();
    assert.equal(reply.status, 200);
    assert.deepEqual(reply.body, {
      items: [
        {
          schemaVersion: 2,
          submissionId: id,
          formType: "contact",
          ...person(
            "Test Contact",
            "test.contact@example.com",
            "+971 50 000 0001",
          ),
          subject: "Test subject",
          message: "Dummy contact message",
        },
      ],
    });
  });

  test("property enquiry form, with project and budget", async () => {
    const id = await queue(enquiry());
    assert.deepEqual((await pending()).body.items, [
      {
        schemaVersion: 2,
        submissionId: id,
        formType: "property",
        ...person("Test Buyer", "test.enquiry@example.com", "+971 50 000 0002"),
        interestedIn: "off-plan",
        interestedEmirate: "dubai",
        propertyType: "apartment",
        budgetMin: 1500000,
        budgetMax: 3000000,
        budgetExplicit: true,
        message: "I'm interested in Sobha Central.",
        propertyId: "1",
        propertyName: "Sobha Central",
        propertySlug: "sobha-central",
      },
    ]);
  });

  test("brochure form", async () => {
    const id = await queue(brochure());
    assert.deepEqual((await pending()).body.items, [
      {
        schemaVersion: 2,
        submissionId: id,
        formType: "brochure",
        ...person(
          "Test Reader",
          "test.brochure@example.com",
          "+971 50 000 0003",
        ),
        propertyId: "1",
        propertyName: "Sobha Central",
        community: "Sheikh Zayed Road",
        developer: "Sobha Realty",
        propertyStatus: "Off Plan",
      },
    ]);
  });

  test("an untouched budget and empty fields", async () => {
    const request = withValues(enquiry(), {
      interestedIn: "",
      interestedEmirate: "",
      propertyType: "",
      message: "",
    });
    delete request.budgetExplicit;
    delete request.propertySlug;
    await queue(request);
    const [item] = (await pending()).body.items;
    assert.equal(item.budgetExplicit, false);
    for (const field of [
      "interestedIn",
      "interestedEmirate",
      "propertyType",
      "message",
      "propertyId",
      "propertyName",
      "propertySlug",
    ])
      assert.ok(!(field in item), field);
  });

  test("a phone number the CRM would refuse is not queued", async () => {
    const reply = await submit(withValues(contact(), { phone: "abcdefgh" }));
    assert.equal(reply.status, 400);
    assert.deepEqual(await pendingIds(), []);
  });
});

describe("pending", () => {
  test("empty queue", async () => {
    const reply = await pending();
    assert.equal(reply.status, 200);
    assert.deepEqual(reply.body, { items: [] });
    assert.equal(reply.headers.get("cache-control"), "no-store");
  });

  test("collecting does not remove anything", async () => {
    const id = await queue(contact());
    assert.deepEqual(await pendingIds(), [id]);
    assert.deepEqual(await pendingIds(), [id]);
  });

  test("oldest first, at most 25, and the rest after acknowledging", async () => {
    const ids = [];
    for (let count = 0; count < 27; count++) {
      ids.push(await queue(contact()));
      await new Promise((resolve) => setTimeout(resolve, 2));
    }
    assert.deepEqual(await pendingIds("?limit=2"), ids.slice(0, 2));
    assert.deepEqual(await pendingIds(), ids.slice(0, 25));
    assert.deepEqual(await pendingIds("?limit=25"), ids.slice(0, 25));
    await ack(ids.slice(0, 25));
    assert.deepEqual(await pendingIds(), ids.slice(25));
  });

  test("wrong limits are refused", async () => {
    for (const limit of ["0", "26", "-1", "1.5", "all", ""]) {
      assert.equal((await pending(`?limit=${limit}`)).status, 400, limit);
    }
  });

  test("an unreadable entry does not hide the others", async () => {
    const [broken, good] = [await queue(contact()), await queue(contact())];
    const entry = store.values.get(`crm:test:item:${broken}`);
    const other = store.values.get(`crm:test:item:${good}`);
    // Copying one entry's data to another ID must not work either.
    entry.value = other.value;
    assert.deepEqual(await pendingIds(), [good]);
  });
});

describe("acknowledgement", () => {
  test("removes only the acknowledged enquiry and records the time", async () => {
    const [first, second] = [await queue(contact()), await queue(brochure())];
    const reply = await ack([first]);
    assert.equal(reply.status, 200);
    assert.deepEqual(reply.body, { acknowledged: [first] });
    assert.deepEqual(await pendingIds(), [second]);

    const item = JSON.parse(store.values.get(`crm:test:item:${first}`).value);
    const time = store.values.get(`crm:test:ack:${first}`).value;
    assert.ok(Date.parse(item.createdAt) <= Date.parse(time));
  });

  test("repeating it succeeds and keeps the first time", async () => {
    const id = await queue(contact());
    await ack([id]);
    const time = store.values.get(`crm:test:ack:${id}`).value;
    assert.deepEqual((await ack([id, id])).body, { acknowledged: [id] });
    assert.equal(store.values.get(`crm:test:ack:${id}`).value, time);
  });

  test("unknown and badly formed IDs do not affect valid ones", async () => {
    const [id, other] = [await queue(contact()), await queue(contact())];
    const unknown = randomUUID();
    const reply = await ack([unknown, id, "nope", 7]);
    assert.equal(reply.status, 422);
    assert.deepEqual(reply.body, {
      status: "error",
      code: "rejected_ids",
      acknowledged: [id],
      rejected: [unknown, "nope", 7],
    });
    assert.deepEqual(await pendingIds(), [other]);
    assert.ok(!store.values.has(`crm:test:ack:${unknown}`));
  });

  test("only rejected IDs is never a success", async () => {
    const id = await queue(contact());
    for (const rejected of [[randomUUID()], ["nope"]]) {
      const reply = await ack(rejected);
      assert.equal(reply.status, 422);
      assert.deepEqual(reply.body.acknowledged, []);
      assert.deepEqual(reply.body.rejected, rejected);
    }
    assert.deepEqual(await pendingIds(), [id]);
  });

  test("invalid requests are refused", async () => {
    const id = await queue(contact());
    const send = (body, headers) => ack([], { body, headers });
    assert.equal((await send("{")).status, 400);
    assert.equal((await send("[]")).status, 400);
    assert.equal((await send('{"submissionIds":[]}')).status, 400);
    assert.equal(
      (await send(JSON.stringify({ submissionIds: id }))).status,
      400,
    );
    assert.equal(
      (await send(JSON.stringify({ submissions: [id] }))).status,
      400,
    );
    assert.equal((await ack(Array(101).fill(id))).status, 400);
    assert.equal((await send("x".repeat(17000))).status, 413);
    assert.equal(
      (await send("{}", { "Content-Type": "text/plain" })).status,
      415,
    );
    assert.deepEqual(await pendingIds(), [id]);
  });

  test("a retry after acknowledgement is not queued again", async () => {
    const request = contact();
    await queue(request);
    await ack([request.submissionId]);
    assert.equal((await submit(request)).body.status, "duplicate");
    assert.deepEqual(await pendingIds(), []);
  });
});

describe("access", () => {
  const wrong = {
    "no credential": { key: null },
    "wrong credential": { key: randomBytes(32).toString("hex") },
    "63 characters": { key: API_KEY.slice(0, 63) },
    "65 characters": { key: `${API_KEY}0` },
    "not hexadecimal": { key: "z".repeat(64) },
    "encryption key": { key: ENCRYPTION_KEY },
    "wrong scheme": { key: null, headers: { Authorization: API_KEY } },
  };
  for (const [name, options] of Object.entries(wrong)) {
    test(`${name} is refused by both endpoints`, async () => {
      const id = await queue(contact());
      const before = store.requestCount();
      for (const reply of [
        await pending("", options),
        await ack([id], options),
      ]) {
        assert.equal(reply.status, 401);
        assert.deepEqual(reply.body, { status: "error", code: "unauthorized" });
      }
      assert.equal(store.requestCount(), before, "the store was not touched");
      assert.deepEqual(await pendingIds(), [id]);
    });
  }

  test("a credential in the address is not accepted", async () => {
    const reply = await pending(`?key=${API_KEY}`, { key: null });
    assert.equal(reply.status, 401);
  });

  test("other methods are refused", async () => {
    assert.equal((await call("pending", { method: "POST" })).status, 405);
    assert.equal((await call("ack")).status, 405);
  });

  test("the 121st request from one address is refused", async () => {
    const headers = { "X-Forwarded-For": "203.0.113.9" };
    const send = () => pending("", { headers, key: null });
    const first = await Promise.all(Array.from({ length: 120 }, send));
    assert.ok(first.every((reply) => reply.status === 401));
    assert.equal((await send()).status, 429);
  });
});

describe("where it is closed", () => {
  const closed = {
    disabled: [404, 200],
    productionOff: [404, 200],
    live: [503, 503],
    livePreview: [503, 503],
    production: [503, 503],
    productionTest: [503, 503],
    liveOff: [404, 200],
    livePush: [503, 503],
    weakKey: [503, 503],
    sameKeys: [503, 503],
    weakTestKey: [503, 503],
    sharedKey: [503, 503],
  };
  for (const [name, [endpoint, form]] of Object.entries(closed)) {
    test(name, async () => {
      const site = sites[name];
      const before = store.requestCount();
      assert.equal((await pending("", { site })).status, endpoint);
      assert.equal((await ack([randomUUID()], { site })).status, endpoint);
      const reply = await submit(contact(), site);
      assert.equal(reply.status, form);
      assert.notEqual(reply.body.status, "queued");
      assert.equal(store.requestCount(), before, "the store was not touched");
    });
  }

  test("the official format is also active with an outside database", async () => {
    const site = sites.remote;
    assert.equal((await pending("", { site, key: null })).status, 401);
    // Past the credential check; this address does not exist.
    const reply = await pending("", { site });
    assert.equal(reply.status, 503);
    assert.equal(reply.body.code, "queue_unavailable");
  });
});

describe("only dummy enquiries", () => {
  const real = {
    "real email address": { email: "someone@example.ae" },
    "real name with a dummy address": { fullName: "Sara Ahmed" },
    "name that only begins like test": { fullName: "Testa Rossi" },
  };
  for (const [name, values] of Object.entries(real)) {
    test(`${name} is skipped`, async () => {
      for (const form of [contact(), enquiry(), brochure()]) {
        const reply = await submit(withValues(form, values));
        assert.deepEqual(reply.body, { status: "skipped" });
      }
      assert.equal(store.values.size, 0);
    });
  }
});

describe("production queues", () => {
  const real = (form) =>
    withValues(form, {
      fullName: "Sara Ahmed",
      email: "sara@customer-mail.ae",
      phone: "+971 55 123 4567",
    });
  const forms = () => [contact(), enquiry(), brochure()];
  const idsAt = async (site, key = API_KEY) =>
    (await pending("", { site, key })).body.items.map(
      (item) => item.submissionId,
    );
  const send = async (requests, site) => {
    const statuses = [];
    for (const request of requests)
      statuses.push((await submit(request, site)).body.status);
    return statuses;
  };

  for (const name of ["liveCheck", "liveTypo"]) {
    test(`${name}: test enquiries reach the test queue only`, async () => {
      const site = sites[name];
      assert.deepEqual(await send(forms().map(real), site), [
        "skipped",
        "skipped",
        "skipped",
      ]);
      assert.equal(store.values.size, 0);

      const dummies = forms();
      const ids = dummies.map((request) => request.submissionId);
      assert.deepEqual(await send(dummies, site), Array(3).fill("queued"));
      assert.deepEqual(await send(dummies, site), Array(3).fill("duplicate"));
      assert.deepEqual(await idsAt(site, TEST_API_KEY), ids);
      assert.deepEqual(await idsAt(site), [], "the live queue stays empty");
      assert.ok(
        [...store.values.keys()].every((key) =>
          key.startsWith("crm:production-test:"),
        ),
      );

      const options = { site, key: TEST_API_KEY };
      assert.deepEqual((await ack(ids, options)).body, { acknowledged: ids });
      assert.deepEqual((await ack(ids, options)).body, { acknowledged: ids });
      assert.deepEqual(await idsAt(site, TEST_API_KEY), []);
      assert.deepEqual(await send(dummies, site), Array(3).fill("duplicate"));
      assert.deepEqual(await idsAt(site, TEST_API_KEY), []);
    });
  }

  test("the test credential cannot read or acknowledge real enquiries", async () => {
    const site = sites.liveOpen;
    const customer = real(contact());
    const id = customer.submissionId;
    assert.deepEqual(await send([customer], site), ["queued"]);

    assert.deepEqual(await idsAt(site, TEST_API_KEY), []);
    const reply = await ack([id], { site, key: TEST_API_KEY });
    assert.equal(reply.status, 422);
    assert.deepEqual(reply.body.acknowledged, []);
    assert.deepEqual(await idsAt(site), [id], "still waiting for the live key");
  });

  test("the live credential cannot read or acknowledge test enquiries", async () => {
    const site = sites.liveOpen;
    const dummy = contact();
    await send([dummy], site);
    assert.deepEqual(await idsAt(site), []);
    assert.equal((await ack([dummy.submissionId], { site })).status, 422);
    assert.deepEqual(await idsAt(site, TEST_API_KEY), [dummy.submissionId]);
  });

  test("nothing in the request can choose the other queue", async () => {
    const site = sites.liveOpen;
    await send([real(contact())], site);
    for (const query of [
      "?namespace=live",
      "?queue=live",
      "?limit=25&live=true",
    ])
      assert.deepEqual(
        (await pending(query, { site, key: TEST_API_KEY })).body,
        { items: [] },
      );
    const headers = { "X-Queue": "live", "X-Namespace": "live" };
    assert.deepEqual(
      (await pending("", { site, key: TEST_API_KEY, headers })).body,
      { items: [] },
    );
  });

  test("without a test credential, test enquiries are skipped", async () => {
    const site = sites.liveNoTest;
    assert.deepEqual(await send(forms(), site), Array(3).fill("skipped"));
    assert.equal(store.values.size, 0);
    assert.equal((await pending("", { site, key: TEST_API_KEY })).status, 401);
  });

  test("the live-only switches do nothing on Preview", async () => {
    const site = sites.previewReal;
    assert.deepEqual(
      await send(forms().map(real), site),
      Array(3).fill("skipped"),
    );
    assert.equal(store.values.size, 0);
    assert.equal((await pending("", { site, key: TEST_API_KEY })).status, 401);
  });

  test("with every switch on, real enquiries are queued once", async () => {
    const site = sites.liveOpen;
    const requests = forms().map(real);
    const ids = requests.map((request) => request.submissionId);
    assert.deepEqual(await send(requests, site), Array(3).fill("queued"));
    assert.deepEqual(await send(requests, site), Array(3).fill("duplicate"));
    const { items } = (await pending("", { site })).body;
    assert.deepEqual(
      items.map(({ formType, name, email }) => [formType, name, email]),
      ["contact", "property", "brochure"].map((formType) => [
        formType,
        "Sara Ahmed",
        "sara@customer-mail.ae",
      ]),
    );
    assert.deepEqual((await ack(ids, { site })).body, { acknowledged: ids });
    assert.deepEqual(await idsAt(site), []);
  });

  test("pausing keeps waiting enquiries available to the live key", async () => {
    const customer = real(contact());
    await send([customer], sites.liveOpen);
    assert.deepEqual(await send([real(contact())], sites.liveCheck), [
      "skipped",
    ]);
    assert.deepEqual(await idsAt(sites.liveCheck), [customer.submissionId]);
    assert.deepEqual(await idsAt(sites.liveCheck, TEST_API_KEY), []);
  });

  test("a credential is still required", async () => {
    const site = sites.liveOpen;
    for (const key of [null, ENCRYPTION_KEY, randomBytes(32).toString("hex")]) {
      assert.equal((await pending("", { site, key })).status, 401);
      assert.equal((await ack([randomUUID()], { site, key })).status, 401);
    }
  });

  test("Preview and production entries stay apart in one database", async () => {
    const preview = await queue(contact());
    const dummy = contact();
    await send([dummy], sites.liveOpen);
    assert.deepEqual(await pendingIds(), [preview]);
    assert.deepEqual(await idsAt(sites.liveOpen, TEST_API_KEY), [
      dummy.submissionId,
    ]);
    assert.deepEqual(await idsAt(sites.liveOpen), []);
  });

  test("real details are encrypted in the database", async () => {
    await send([real(contact())], sites.liveOpen);
    const stored = JSON.stringify([...store.values]);
    for (const detail of ["Sara", "customer-mail", "123 4567"])
      assert.ok(!stored.includes(detail), detail);
  });

  test("an enquiry the CRM would refuse is logged without details", async () => {
    const site = sites.liveOpen;
    const request = withValues(real(contact()), { phone: "call-me-please" });
    assert.equal((await submit(request, site)).status, 400);
    assert.match(site.log, /"outcome":"invalid"/);
    assert.ok(site.log.includes(request.submissionId));
    assert.ok(!site.log.includes("call-me-please"));
  });
});

describe("storage", () => {
  test("survives a restart, and is shared by several servers", async () => {
    const id = await queue(contact());
    const restarted = await startSite(settings);
    try {
      for (const site of [restarted, sites.second]) {
        const { body } = await pending("", { site });
        assert.deepEqual(
          body.items.map((item) => item.submissionId),
          [id],
        );
      }
      await ack([id], { site: restarted });
      assert.deepEqual(await pendingIds(), []);
    } finally {
      restarted.process.kill();
    }
  });

  test("the same enquiry sent many times at once is stored once", async () => {
    const request = contact();
    const replies = await Promise.all(
      Array.from({ length: 12 }, (_, index) =>
        submit(request, index % 2 ? sites.queue : sites.second),
      ),
    );
    const statuses = replies.map((reply) => reply.body.status).sort();
    assert.deepEqual(statuses, [...Array(11).fill("duplicate"), "queued"]);
    assert.deepEqual(await pendingIds(), [request.submissionId]);
  });

  test("changed details under the same ID never overwrite", async () => {
    const request = contact();
    await queue(request);
    const reply = await submit(withValues(request, { message: "Changed" }));
    assert.equal(reply.status, 409);
    assert.equal(reply.body.code, "submission_conflict");
    const [item] = (await pending()).body.items;
    assert.equal(item.message, "Dummy contact message");
  });

  test("collecting, acknowledging and adding at the same time", async () => {
    const early = await Promise.all(
      Array.from({ length: 10 }, () => queue(contact())),
    );
    const [late] = await Promise.all([
      Promise.all(Array.from({ length: 10 }, () => queue(brochure()))),
      ack(early.slice(0, 6)),
      ack(early.slice(4), { site: sites.second }),
      pending(),
      pending("", { site: sites.second }),
    ]);
    assert.deepEqual((await pendingIds()).sort(), [...late].sort());
  });

  test("the database only ever holds encrypted details", async () => {
    await queue(contact());
    await queue(enquiry());
    const stored = JSON.stringify([
      ...store.values,
      ...store.sets.get(PENDING),
    ]);
    for (const detail of ["Test ", "example.com", "+971", "Sobha", "message"])
      assert.ok(!stored.includes(detail), detail);
  });

  test("entries delete themselves after 7 days", async () => {
    const id = await queue(contact());
    const entry = store.values.get(`crm:test:item:${id}`);
    assert.ok(Math.abs(entry.expiresAt - Date.now() - 7 * DAY) < 10_000);

    // Pretend a week has passed.
    entry.expiresAt = 0;
    store.sets.get(PENDING).set(id, Date.now() - 8 * DAY);
    assert.deepEqual(await pendingIds(), []);
    assert.equal(store.sets.get(PENDING).size, 0);
  });

  test("a full queue refuses more", async () => {
    store.sets.set(
      PENDING,
      new Map(Array.from({ length: 500 }, () => [randomUUID(), Date.now()])),
    );
    const reply = await submit(contact());
    assert.equal(reply.status, 503);
    assert.equal(reply.body.code, "queue_full");
  });

  test("a database failure is reported, and a retry works", async () => {
    const request = contact();
    store.setFailing(true);
    assert.equal((await submit(request)).body.code, "queue_unavailable");
    assert.equal((await pending()).status, 503);
    assert.equal((await ack([request.submissionId])).status, 503);
    store.setFailing(false);
    await queue(request);
  });
});

describe("secrets and personal data", () => {
  test("logs contain none", () => {
    for (const { log } of Object.values(sites)) {
      for (const secret of [
        API_KEY,
        TEST_API_KEY,
        ENCRYPTION_KEY,
        STORE_TOKEN,
        store.url,
        "example.com",
        "Test Contact",
        "+971",
        "Sara",
        "customer-mail",
      ])
        assert.ok(!log.includes(secret), `found "${secret}" in the logs`);
    }
    assert.match(sites.queue.log, /"outcome":"queued"/);
  });

  test("files sent to the browser mention no queue settings", async () => {
    const folder = path.join(ROOT, ".next/static");
    const files = await readdir(folder, {
      recursive: true,
      withFileTypes: true,
    });
    for (const file of files.filter((entry) => entry.isFile())) {
      const content = await readFile(
        path.join(file.parentPath, file.name),
        "utf8",
      );
      assert.ok(
        !/UPSTASH_|CRM_QUEUE|CRM_LIVE|CRM_TEST_API|crm:(test|production-test|live):/.test(
          content,
        ),
        file.name,
      );
    }
  });
});
