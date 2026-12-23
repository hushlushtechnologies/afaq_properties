// Runs the production build in each operating mode against the mock CRM.
// Needs a build first: npm run build, then npm run test:crm
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { readdir, readFile } from "node:fs/promises";
import { createServer } from "node:net";
import path from "node:path";
import { after, before, describe, test } from "node:test";
import { brochure, contact, enquiry, withValues } from "./fixtures.mjs";
import { startMockCrm } from "./mock-crm.mjs";

const ROOT = path.resolve(import.meta.dirname, "../..");
const NEXT = path.join(ROOT, "node_modules/next/dist/bin/next");
const TEST_KEY = "dummy-key-for-exposure-test";

let mock;
const sites = {};
let nextIp = 1;

async function freePort() {
  const server = createServer();
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  await new Promise((resolve) => server.close(resolve));
  return port;
}

async function startSite(env) {
  const port = await freePort();
  const site = { origin: `http://127.0.0.1:${port}`, log: "" };
  site.process = spawn(
    process.execPath,
    [NEXT, "start", "-p", String(port), "-H", "127.0.0.1"],
    {
      cwd: ROOT,
      // Empty strings stop a developer's own .env.local from taking effect.
      env: {
        ...process.env,
        CRM_INTEGRATION_ENABLED: "",
        CRM_TEST_MODE: "",
        CRM_API_URL: "",
        CRM_API_KEY: "",
        ...env,
      },
    },
  );
  site.process.stdout.on("data", (data) => (site.log += data));
  site.process.stderr.on("data", (data) => (site.log += data));

  for (let attempt = 0; attempt < 150; attempt++) {
    if (site.process.exitCode !== null) break;
    try {
      await fetch(`${site.origin}/robots.txt`);
      return site;
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
  }
  throw new Error(`The site did not start:\n${site.log}`);
}

/** Every call uses its own IP address unless a test sets one. */
async function post(site, body, { headers = {}, raw } = {}) {
  const response = await fetch(`${site.origin}/api/crm/enquiry`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Origin: site.origin,
      "X-Forwarded-For": `192.0.2.${nextIp++}`,
      ...headers,
    },
    body: raw ?? JSON.stringify(body),
  });
  return { status: response.status, body: await response.json() };
}

const received = (id) =>
  mock.received.filter((entry) => entry.body.submissionId === id);

before(async () => {
  mock = await startMockCrm();
  const names = [
    "off",
    "notExactlyTrue",
    "simulated",
    "test",
    "testNoContract",
    "live",
  ];
  const started = await Promise.all([
    startSite({ CRM_API_URL: mock.url, CRM_API_KEY: TEST_KEY }),
    startSite({
      CRM_INTEGRATION_ENABLED: "TRUE",
      CRM_TEST_MODE: "false",
      CRM_API_URL: mock.url,
      CRM_API_KEY: TEST_KEY,
    }),
    startSite({ CRM_INTEGRATION_ENABLED: "true" }),
    startSite({
      CRM_INTEGRATION_ENABLED: "true",
      CRM_TEST_MODE: "true",
      CRM_API_URL: mock.url,
      CRM_API_KEY: TEST_KEY,
    }),
    startSite({
      CRM_INTEGRATION_ENABLED: "true",
      CRM_TEST_MODE: "true",
      CRM_API_URL: "https://crm.example.com/leads",
      CRM_API_KEY: TEST_KEY,
    }),
    startSite({
      CRM_INTEGRATION_ENABLED: "true",
      CRM_TEST_MODE: "false",
      CRM_API_URL: "https://crm.example.com/leads",
      CRM_API_KEY: TEST_KEY,
    }),
  ]);
  names.forEach((name, index) => (sites[name] = started[index]));
});

after(() => {
  for (const site of Object.values(sites)) site.process.kill();
  mock?.close();
});

describe("disabled", () => {
  test("is the default, and sends nothing for any form", async () => {
    for (const request of [contact(), enquiry(), brochure()]) {
      const reply = await post(sites.off, request);
      assert.deepEqual(reply, { status: 200, body: { status: "disabled" } });
      assert.equal(received(request.submissionId).length, 0);
    }
  });

  test('only the exact value "true" switches it on', async () => {
    const reply = await post(sites.notExactlyTrue, contact());
    assert.equal(reply.body.status, "disabled");
  });
});

describe("missing configuration", () => {
  test("live mode refuses to send without the official contract", async () => {
    const reply = await post(sites.live, contact());
    assert.deepEqual(reply, {
      status: 503,
      body: { status: "error", code: "not_configured" },
    });
    assert.match(sites.live.log, /official CRM API contract/);
    assert.ok(!sites.live.log.includes(TEST_KEY));
  });

  test("test mode refuses an outside address without the contract", async () => {
    const reply = await post(sites.testNoContract, contact());
    assert.equal(reply.status, 503);
  });

  test("test mode without an address simulates delivery", async () => {
    const reply = await post(sites.simulated, contact());
    assert.deepEqual(reply, { status: 200, body: { status: "simulated" } });
  });
});

describe("field mapping", () => {
  async function deliver(request) {
    const reply = await post(sites.test, request);
    assert.deepEqual(reply, { status: 200, body: { status: "delivered" } });
    const [entry, ...extra] = received(request.submissionId);
    assert.equal(extra.length, 0);
    const { submittedAt, ...rest } = entry.body;
    assert.ok(!Number.isNaN(Date.parse(submittedAt)));
    return rest;
  }

  const sobhaCentral = {
    id: "1",
    slug: "sobha-central",
    name: "Sobha Central",
    emirate: "Dubai",
    community: "Sheikh Zayed Road",
    developer: "Sobha Realty",
    status: "Off Plan",
  };

  test("contact form", async () => {
    const request = contact();
    assert.deepEqual(await deliver(request), {
      submissionId: request.submissionId,
      formType: "contact",
      sourcePage: "/contact-us",
      customer: {
        fullName: "Test Contact",
        email: "test.contact@example.com",
        phone: "+971 50 000 0001",
      },
      subject: "Test subject",
      message: "Dummy contact message",
    });
  });

  test("property enquiry form, with property and budget", async () => {
    const request = enquiry();
    assert.deepEqual(await deliver(request), {
      submissionId: request.submissionId,
      formType: "enquiry",
      sourcePage: "/enquiry",
      customer: {
        fullName: "Test Buyer",
        email: "test.enquiry@example.com",
        phone: "+971 50 000 0002",
      },
      message: "I'm interested in Sobha Central.",
      requirements: {
        interestedIn: "off-plan",
        interestedEmirate: "dubai",
        propertyType: "apartment",
      },
      budget: {
        min: 1500000,
        max: 3000000,
        currency: "AED",
        isFullRange: false,
      },
      property: sobhaCentral,
    });
  });

  test("brochure form", async () => {
    const request = brochure();
    assert.deepEqual(await deliver(request), {
      submissionId: request.submissionId,
      formType: "brochure",
      sourcePage: "/properties",
      customer: {
        fullName: "Test Reader",
        email: "test.brochure@example.com",
        phone: "+971 50 000 0003",
      },
      property: sobhaCentral,
    });
  });

  test("empty optional fields are left out", async () => {
    const lead = await deliver(
      withValues(contact(), { subject: "", message: "" }),
    );
    assert.ok(!("subject" in lead) && !("message" in lead));
  });

  test("an untouched budget slider is marked as the full range", async () => {
    const properties = JSON.parse(
      await readFile(path.join(ROOT, "src/data/hero/properties.json"), "utf8"),
    );
    const prices = properties
      .filter((property) => property.publishStatus === "published")
      .map((property) => property.startingPrice);
    const lead = await deliver(
      withValues(enquiry(), {
        budgetMin: Math.floor(Math.min(...prices) / 10000) * 10000,
        budgetMax: Math.ceil(Math.max(...prices) / 10000) * 10000,
      }),
    );
    assert.equal(lead.budget.isFullRange, true);
  });

  test("an unknown property slug is ignored", async () => {
    const lead = await deliver(enquiry({ propertySlug: "does-not-exist" }));
    assert.ok(!("property" in lead));
  });
});

describe("invalid requests", () => {
  const invalid = {
    "bad email": [withValues(contact(), { email: "nope" }), "values.email"],
    "short phone": [withValues(contact(), { phone: "12" }), "values.phone"],
    "long message": [
      withValues(enquiry(), { message: "x".repeat(501) }),
      "values.message",
    ],
    "unknown dropdown value": [
      withValues(enquiry(), { propertyType: "castle" }),
      "values.propertyType",
    ],
    "budget as text": [
      withValues(enquiry(), { budgetMin: "AED 1" }),
      "values.budgetMin",
    ],
    "budget reversed": [
      withValues(enquiry(), { budgetMin: 3000000, budgetMax: 1000000 }),
      "values.budgetMin",
    ],
    "unknown form": [contact({ formType: "other" }), "formType"],
    "unknown property": [brochure({ propertyId: "999" }), "propertyId"],
    "invented property name": [brochure({ propertyName: "Fake" }), "body"],
    "query string in page": [
      contact({ sourcePage: "/enquiry?email=a" }),
      "sourcePage",
    ],
    "bad submission ID": [contact({ submissionId: "1" }), "submissionId"],
  };

  for (const [name, [request, field]] of Object.entries(invalid)) {
    test(name, async () => {
      const reply = await post(sites.test, request);
      assert.deepEqual(reply, {
        status: 400,
        body: { status: "error", code: "invalid_enquiry", fields: [field] },
      });
      assert.equal(received(request.submissionId).length, 0);
    });
  }

  test("broken JSON", async () => {
    const reply = await post(sites.test, null, { raw: "{" });
    assert.equal(reply.status, 400);
    assert.equal(reply.body.code, "invalid_json");
  });

  test("body too large", async () => {
    const reply = await post(sites.test, null, { raw: "x".repeat(17000) });
    assert.equal(reply.status, 413);
  });

  test("not JSON", async () => {
    const reply = await post(sites.test, contact(), {
      headers: { "Content-Type": "text/plain" },
    });
    assert.equal(reply.status, 415);
  });

  test("sent from another website", async () => {
    const reply = await post(sites.test, contact(), {
      headers: { Origin: "https://other.example" },
    });
    assert.equal(reply.status, 403);
  });

  test("no Origin header", async () => {
    const response = await fetch(`${sites.test.origin}/api/crm/enquiry`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(contact()),
    });
    assert.equal(response.status, 403);
  });

  test("GET is not allowed", async () => {
    const response = await fetch(`${sites.test.origin}/api/crm/enquiry`);
    assert.equal(response.status, 405);
  });
});

describe("protection", () => {
  test("test mode never forwards a non-dummy email address", async () => {
    const request = withValues(contact(), { email: "someone@example.ae" });
    const reply = await post(sites.test, request);
    assert.deepEqual(reply, { status: 200, body: { status: "skipped" } });
    assert.equal(received(request.submissionId).length, 0);
  });

  test("the browser cannot choose the mode", async () => {
    const reply = await post(sites.test, contact({ testMode: false }));
    assert.equal(reply.status, 400);
  });

  test("a filled anti-spam field is dropped", async () => {
    const request = contact({ honeypot: "spam" });
    const reply = await post(sites.test, request);
    assert.equal(reply.body.status, "skipped");
    assert.equal(received(request.submissionId).length, 0);
  });

  test("duplicates arrive once, even at the same moment", async () => {
    const request = contact();
    const replies = await Promise.all([
      post(sites.test, request),
      post(sites.test, request),
      post(sites.test, request),
    ]);
    assert.deepEqual(replies.map((reply) => reply.body.status).sort(), [
      "delivered",
      "duplicate",
      "duplicate",
    ]);
    assert.equal(received(request.submissionId).length, 1);
  });

  test("the 11th request from one address is refused", async () => {
    const headers = { "X-Forwarded-For": "198.51.100.7" };
    for (let count = 1; count <= 10; count++) {
      const reply = await post(sites.simulated, contact(), { headers });
      assert.equal(reply.status, 200, `request ${count}`);
    }
    const blocked = await post(sites.simulated, contact(), { headers });
    assert.deepEqual(blocked, {
      status: 429,
      body: { status: "error", code: "rate_limited" },
    });
    assert.equal((await post(sites.simulated, contact())).status, 200);
  });
});

describe("CRM problems", () => {
  const failures = {
    reject: "CRM refuses the lead",
    broken: "CRM has an internal error",
    login: "CRM shows a sign-in page instead of confirming",
    moved: "CRM redirects elsewhere",
    dropped: "CRM drops the connection",
  };

  for (const [behaviour, name] of Object.entries(failures)) {
    test(name, async () => {
      const request = withValues(contact(), {
        email: `${behaviour}@example.com`,
      });
      const reply = await post(sites.test, request);
      assert.deepEqual(reply, {
        status: 502,
        body: { status: "error", code: "crm_unavailable" },
      });
      assert.ok(!mock.received.some((entry) => entry.path === "/moved"));
    });
  }

  test("a failed enquiry can be sent again", async () => {
    const request = withValues(contact(), { email: "broken@example.com" });
    await post(sites.test, request);
    await post(sites.test, request);
    assert.equal(received(request.submissionId).length, 2);
  });

  test("CRM never answers: gives up after 8 seconds", async () => {
    const startedAt = Date.now();
    const reply = await post(
      sites.test,
      withValues(contact(), { email: "slow@example.com" }),
    );
    assert.deepEqual(reply, {
      status: 504,
      body: { status: "error", code: "crm_timeout" },
    });
    assert.ok(Date.now() - startedAt < 12000);
  });
});

describe("credentials and personal data", () => {
  async function listFiles(directory) {
    const entries = await readdir(directory, {
      recursive: true,
      withFileTypes: true,
    });
    return entries
      .filter((entry) => entry.isFile())
      .map((entry) => path.join(entry.parentPath, entry.name));
  }

  test("files sent to the browser contain no CRM settings", async () => {
    const files = await listFiles(path.join(ROOT, ".next/static"));
    assert.ok(files.length > 0);
    let relayFound = false;
    for (const file of files) {
      const content = await readFile(file, "utf8");
      assert.ok(!/CRM_(API|TEST|INTEGRATION)_/.test(content), file);
      relayFound ||= content.includes("/api/crm/enquiry");
    }
    assert.ok(relayFound, "the check should have read the forms' code");
  });

  test("logs contain no personal data, key or CRM address", () => {
    const { log } = sites.test;
    assert.match(log, /"outcome":"delivered"/);
    assert.match(log, /"outcome":"failed"/);
    for (const secret of [
      "example.com",
      "example.ae",
      "Test Contact",
      "Test Buyer",
      "Test Reader",
      "+971",
      "Dummy contact message",
      TEST_KEY,
      mock.url,
    ]) {
      assert.ok(!log.includes(secret), `found "${secret}" in the logs`);
    }
  });
});

describe("EmailJS", () => {
  test("still sends the same parameters for all three forms", async () => {
    process.env.NEXT_PUBLIC_EMAILJS_SERVICE_ID = "service";
    process.env.NEXT_PUBLIC_EMAILJS_PUBLIC_KEY = "public";
    process.env.NEXT_PUBLIC_EMAILJS_TEMPLATE_ID = "contact";
    process.env.NEXT_PUBLIC_EMAILJS_ENQUIRY_TEMPLATE_ID = "enquiry";
    process.env.NEXT_PUBLIC_EMAILJS_BROCHURE_TEMPLATE_ID = "brochure";
    const email = await import("../../src/lib/conatctUs/email.ts");

    // EmailJS reads this browser value before sending.
    globalThis.location ??= { host: "localhost" };
    // Replaces the network, so no email is ever sent.
    const realFetch = globalThis.fetch;
    const sent = [];
    globalThis.fetch = async (url, init) => {
      sent.push({ url: String(url), ...JSON.parse(init.body) });
      return new Response("OK");
    };
    try {
      await email.sendContactEmail(contact().values);
      await email.sendEnquiryEmail(enquiry().values);
      await email.sendBrochureEmail(brochure().values, {
        propertyId: "1",
        propertyName: "Sobha Central",
        brochureUrl: "/central.pdf",
        community: "Sheikh Zayed Road",
        developer: "Sobha Realty",
        propertyStatus: "Off Plan",
      });
    } finally {
      globalThis.fetch = realFetch;
    }

    assert.ok(sent.every((mail) => mail.url.includes("api.emailjs.com")));
    assert.deepEqual(
      sent.map((mail) => [mail.template_id, mail.template_params]),
      [
        [
          "contact",
          {
            name: "Test Contact",
            email: "test.contact@example.com",
            phone: "+971 50 000 0001",
            subject: "Test subject",
            message: "Dummy contact message",
          },
        ],
        [
          "enquiry",
          {
            name: "Test Buyer",
            email: "test.enquiry@example.com",
            phone: "+971 50 000 0002",
            interestedIn: "off-plan",
            emirate: "dubai",
            propertyType: "apartment",
            budgetMin: `AED ${(1500000).toLocaleString()}`,
            budgetMax: `AED ${(3000000).toLocaleString()}`,
            message: "I'm interested in Sobha Central.",
          },
        ],
        [
          "brochure",
          {
            name: "Test Reader",
            email: "test.brochure@example.com",
            phone: "+971 50 000 0003",
            propertyName: "Sobha Central",
            propertyId: "1",
            community: "Sheikh Zayed Road",
            developer: "Sobha Realty",
            propertyStatus: "Off Plan",
            brochureRequested: "Yes — PDF available",
          },
        ],
      ],
    );
  });
});
