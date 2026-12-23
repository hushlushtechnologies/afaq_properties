# CRM Integration: Implementation Plan

**Status:** Superseded on 23 December 2026. The relay has been built; use `docs/CRM-INTEGRATION-SETUP.md` and `docs/CRM-INTEGRATION-HANDOVER.md` instead. Kept as the original proposal.
**Prepared on:** 23 December 2026
**Code version:** branch `main`, commit `25aa21e`
**Companion document:** `CRM-INTEGRATION-HANDOVER.md` (full field rules, schemas, code excerpts and property list)

This is an internal document because it describes hosting and security. To share questions with the CRM team, send [section 8](#8-missing-information-from-the-crm-team) and the handover document.

## Contents

1. [Summary and decisions](#1-summary-and-decisions)
2. [Existing forms](#2-existing-forms)
3. [Field mapping](#3-field-mapping)
4. [Proposed architecture](#4-proposed-architecture)
5. [New files](#5-new-files)
6. [Existing files to modify](#6-existing-files-to-modify)
7. [Environment variables](#7-environment-variables)
8. [Missing information from the CRM team](#8-missing-information-from-the-crm-team)
9. [Security plan](#9-security-plan)
10. [Error handling](#10-error-handling)
11. [Testing plan](#11-testing-plan)
12. [Production deployment plan](#12-production-deployment-plan)

---

## 1. Summary and decisions

Each form will keep sending its email through EmailJS exactly as it does now. Separately, it will send a copy of the enquiry to a new route on the website's own server, `POST /api/crm/enquiries`. That route checks the data and passes it to the CRM using credentials that never reach the browser.

- EmailJS alone decides what the visitor sees. A CRM failure is never shown to them and never blocks the email.
- The integration is off by default and controlled by a server-side flag.
- No new packages are needed.
- The page design does not change.

### Findings that affect the project

| Finding | Why it matters |
|---|---|
| The CRM preview requires a ChatGPT sign-in and returns `401 Unauthorized` to a direct request | Its screens and fields could not be reviewed. If the API sits behind the same sign-in, the website's server cannot reach it |
| No CRM API contract is available | Endpoint, authentication and field names are marked **TBC** throughout |
| The site is on Vercel's **Hobby** plan, whose terms allow only "personal or non-commercial use" | This is a business website, so the plan needs reviewing regardless of the CRM |
| Hobby keeps runtime logs for 1 hour | A failed CRM delivery could go unnoticed. The enquiry email remains the backup record |
| Vercel functions run in Washington, D.C. (`iad1`) | Customer data would pass through the USA on its way to the CRM |

### Decisions needed from you

| # | Decision | Recommendation |
|---|---|---|
| 1 | Upgrade Vercel from Hobby to Pro? | Yes, before go-live: it resolves the terms issue and keeps logs for 1 day |
| 2 | Add an invisible anti-spam field to the forms? | Yes. Visitors cannot see it and the layout does not change |
| 3 | Name the CRM in the Privacy Policy? | Yes. Section 6 lists types of technology provider, but not a CRM. Have the wording checked legally |
| 4 | Add consent text to the brochure form? | Yes, but it is a visible change, so it is **not** included unless you approve it |

---

## 2. Existing forms

| | Contact | Property enquiry | Brochure request |
|---|---|---|---|
| **Where** | `/contact-us` | `/enquiry`, `/enquiry?property=<slug>` | Pop-up on `/` and `/properties` |
| **Component** | `ContactForm` | `EnquiryForm` | `BrochureDownloadModal` |
| **File** | `src/components/contactUs/form/ContactForm.tsx` | `src/components/enquiry/EnquiryForm.tsx` | `src/components/enquiry/brochure/BrochureDownloadModal.tsx` |
| **Schema** | `contactFormSchema` | `enquiryFormSchema` | `brochureFormSchema` |
| **Email function** | `sendContactEmail(values)` | `sendEnquiryEmail(values)` | `sendBrochureEmail(values, property)` |
| **Required fields** | `fullName`, `email`, `phone` | `fullName`, `email`, `phone` | `fullName`, `email`, `phone` |
| **Optional fields** | `subject`, `message` | `interestedIn`, `interestedEmirate`, `propertyType`, `message` | None |
| **Budget fields** | None | `budgetMin`, `budgetMax` (always have a value) | None |
| **Property data** | None | Name in the message text only | `propertyId`, `propertyName`, `brochureUrl`, `community`, `developer`, `propertyStatus` |

All three handlers work the same way: validate, set `loading`, await the EmailJS call, then show success or error. The website currently has no API routes, server actions, middleware, database or automated tests.

---

## 3. Field mapping

The form field names stay as they are. The relay converts them into one internal lead format, and one mapper file converts that into the CRM's format. When the contract arrives, only the mapper and the CRM client depend on it.

The **internal lead field** names are proposals. The **CRM field** column cannot be filled in until the CRM team replies.

| Internal lead field | Contact | Property enquiry | Brochure request | CRM field |
|---|---|---|---|---|
| `submissionId` | Generated | Generated | Generated | TBC |
| `submittedAt` | Set by server | Set by server | Set by server | TBC |
| `formType` | `contact` | `enquiry` | `brochure` | TBC |
| `pagePath` | Page path | Page path | Page path | TBC |
| `fullName` | `fullName` | `fullName` | `fullName` | TBC |
| `email` | `email` | `email` | `email` | TBC |
| `phone` | `phone` | `phone` | `phone` | TBC |
| `subject` | `subject` | – | – | TBC |
| `message` | `message` | `message` | – | TBC |
| `interestedIn` | – | `interestedIn` | – | TBC |
| `interestedEmirate` | – | `interestedEmirate` | – | TBC |
| `propertyType` | – | `propertyType` | – | TBC |
| `budgetMin` | – | `budgetMin` | – | TBC |
| `budgetMax` | – | `budgetMax` | – | TBC |
| `property.id` | – | Looked up from the `?property=` slug | Looked up from `propertyId` | TBC |
| `property.slug`, `property.name` | – | Server lookup | Server lookup | TBC |
| `property.emirate`, `community`, `developer`, `status` | – | Server lookup | Server lookup | TBC |

**Rules**

- **Property details come from the server's own property list.** The browser sends only an ID or slug, so nobody can submit made-up property details. This also gives the Property enquiry form a reliable property link, which it lacks today.
- **A slug means "arrived from this property".** The visitor may have edited the message since, so the CRM should treat it as context.
- **Empty optional fields are left out**, instead of sending `"Not specified"` or `"—"`.
- **Budgets stay as numbers in AED.** An untouched slider sends the full range, currently 590,000 to 11,540,000. The relay will mark this case so that it is not read as a real budget.
- **Phone numbers are sent as typed.** The country code is not guessed; any reformatting waits for the CRM's required format.

---

## 4. Proposed architecture

```text
Visitor submits
      │
      ▼
Existing zod validation (unchanged)
      │
      ├──► EmailJS (unchanged) ──► success or error screen, as today
      │
      └──► POST /api/crm/enquiries        (not awaited, never throws)
                 │
                 ├─ Flag off? ──► 202, body not read, nothing sent
                 ├─ Origin, content type and size checks
                 ├─ zod validation, anti-spam field, duplicate check
                 ├─ Look up property, build the internal lead
                 ├─ Reply 202 to the browser
                 └─ after(): map ──► CRM client ──► CRM API (TBC)
```

**Main choices**

| Choice | Reason |
|---|---|
| One route for all forms, separated by `formType` | One place for security, logging and the flag |
| Browser does not wait for the CRM | A slow CRM cannot delay the visitor |
| `fetch` with `keepalive: true` | The request survives if the visitor changes page straight away |
| Next.js `after()` | Delivery continues on the server after the reply. It is built into the installed Next.js 16.2.12 |
| `submissionId` stays the same on "Try Again" | If the email fails and the visitor retries, the CRM can recognise the same lead |

**Change to each handler (illustration, Contact form)**

```tsx
async function onSubmit(values: ContactFormValues) {
  setStatus("loading");
  relayToCrm({ formType: "contact", values, submissionId }); // new: not awaited
  try {
    await sendContactEmail(values); // unchanged
    // …the rest of the handler is unchanged
```

`submissionId` is created once per enquiry and replaced after a success. The brochure handler sends `property.propertyId` as well. The enquiry handler sends the `?property=` slug.

**Route responses.** The browser ignores these; they exist for testing and monitoring.

| Status | When |
|---|---|
| `202` | Accepted, duplicate, caught by the anti-spam field, or integration disabled |
| `400` | Invalid data; returns field names only, never the submitted values |
| `403` | Request came from another website |
| `405` | Not a POST request |
| `413` / `415` | Body too large / not JSON |
| `429` | Too many requests |
| `503` | Enabled, but settings are missing |

---

## 5. New files

| File | Purpose |
|---|---|
| `src/app/api/crm/enquiries/route.ts` | The server route: runs the checks, replies, starts delivery |
| `src/lib/crm/config.ts` | Reads and checks the environment variables; server-only |
| `src/lib/crm/schema.ts` | Request validation, built on the three existing form schemas |
| `src/lib/crm/guards.ts` | Origin, size and duplicate checks; server-only |
| `src/lib/crm/lead.ts` | Builds the internal lead and looks up the property; server-only |
| `src/lib/crm/mapper.ts` | Internal lead → CRM payload; server-only. **Needs the contract** |
| `src/lib/crm/client.ts` | Calls the CRM with a timeout and safe logging; server-only. **Needs the contract** |
| `src/lib/crm/relay.ts` | Browser helper, `relayToCrm()`; contains no CRM details |
| `src/types/crm.ts` | Shared TypeScript types |
| `src/components/ui/HoneypotField.tsx` | The invisible anti-spam field |
| `.env.example` | Variable names with empty values |
| `tests/crm/fixtures.json` | Dummy enquiries for all three forms |
| `tests/crm/mock-crm.mjs` | A local stand-in for the CRM |
| `tests/crm/relay.test.mjs` | Automated route tests using Node's built-in test runner |

Server-only files will use `import "server-only"`, which makes the build fail if browser code imports them. Next.js handles this without installing a package.

---

## 6. Existing files to modify

| File | Change |
|---|---|
| `src/components/contactUs/form/ContactForm.tsx` | Add the submission ID, one `relayToCrm()` call and the invisible field |
| `src/components/enquiry/EnquiryForm.tsx` | Same, and remember the matched `?property=` slug |
| `src/components/enquiry/brochure/BrochureDownloadModal.tsx` | Same, and pass `property.propertyId` |
| `.gitignore` | Allow `.env.example`; the current `.env*` rule would exclude it |
| `package.json` | Add a `test:crm` script; no new dependencies |
| `src/data/legal/Legal-privacy.ts` | Privacy wording, **only if decision 3 is approved** |

**Will not change:** `src/lib/conatctUs/email.ts`, the three form schemas, form field names, EmailJS templates and settings, `src/lib/properties.ts`, page layouts and styles.

The repository has no Prettier configuration or package. New code will follow the existing formatting, which matches Prettier's defaults, and must pass the existing ESLint setup.

---

## 7. Environment variables

| Variable | Secret | Default | Purpose |
|---|---|---|---|
| `CRM_INTEGRATION_ENABLED` | No | Off | Only the exact value `true` turns delivery on; missing or anything else means off |
| `CRM_API_BASE_URL` | Private | None | CRM address, **TBC**. Must be `https`; `localhost` allowed for testing |
| `CRM_API_KEY` | **Yes** | None | Credential, **TBC**. The name and number of variables depend on the authentication method |

- None use `NEXT_PUBLIC_`, so none reach the browser.
- In Vercel, store the credential as a Sensitive variable. You should enter it yourself; do not send it by chat or email.
- Use separate test credentials for Preview and live credentials for Production only.
- A changed variable takes effect only after a new deployment.

---

## 8. Missing information from the CRM team

**Needed before the mapper and client can be written**

1. The production API address and the exact endpoint for creating a lead. The preview address requires a ChatGPT sign-in; will the API be separate and reachable from a server?
2. Authentication method, header names, and how credentials are issued, renewed and revoked.
3. A test environment with its own credentials.
4. Request format: exact field names, types, required fields and length limits.
5. Accepted values for status, emirate and property type.
6. Success and error responses, with examples, including the ID of the created lead.
7. Whether an idempotency key or external ID is supported, so that a repeated request does not create a second lead.

**Needed before go-live**

8. Phone format, and what happens to numbers without a country code.
9. How properties are identified, and who maintains the mapping to the website's IDs 1–22.
10. How duplicate customers are detected and merged.
11. Rate limits, expected response time and retry rules.
12. Whether callers must come from fixed IP addresses. The website does not have one today.
13. Where customer data is hosted, who can access it, how long it is kept, and how deletion requests are handled.
14. Fields for lead source, page, consent and campaign (UTM) data.
15. A technical contact and support process for outages.

---

## 9. Security plan

| Risk | Control |
|---|---|
| Credentials exposed | Server-only variables and files; the finished browser files are searched for CRM values before release |
| Flooding the route | One Vercel Firewall rule: 10 requests per 10 minutes per IP address on `/api/crm/enquiries` |
| Other websites posting to it | `Origin` must match the site's own host. Scripts can fake this, so it is one layer only |
| Oversized or malformed data | JSON only, 10 KB limit, strict schema, unknown fields rejected, length limits on every field |
| Invented property details | Server looks up the property itself |
| Bots | Invisible field; if filled in, the route replies `202` but sends nothing |
| Duplicate leads | Button disabled while sending (exists today), stable `submissionId`, short-term memory on the server, and the CRM's idempotency support |
| Personal data in logs | Logs contain only `submissionId`, form type, result, status code and duration |
| CRM address misuse | Address comes only from settings, never from the request; redirects are not followed |

**Limits to know about**

- **Rate limiting is per Vercel region,** and Hobby allows one such rule. The firewall settings could not be read, so check in the Vercel dashboard whether that rule is already used. People sharing one office or mobile network also share an IP address, so review the limit after launch.
- **Duplicate prevention is only fully reliable if the CRM supports it.** Server memory is not shared between Vercel instances. If the CRM has no support, the alternative is a small shared store, which would need your approval.
- **These controls protect the CRM route only.** EmailJS is called directly from the browser and stays as it is, so spam emails remain possible.
- If spam still gets through, Vercel BotID could be considered later. It needs an extra package, so it is not included.

---

## 10. Error handling

| EmailJS | CRM | Visitor sees | Result |
|---|---|---|---|
| Works | Works | Success | Email and CRM lead |
| Works | Fails | Success | Email only; failure logged with its `submissionId` |
| Fails | Works | Error with "Try Again" | CRM lead exists; a retry reuses the same `submissionId` |
| Fails | Fails | Error with "Try Again" | Nothing delivered, same as an EmailJS failure today |

- **Timeout:** 8 seconds per CRM request.
- **Retries:** one retry on timeouts, `429` and `5xx`, and **only if** the CRM supports idempotency. Without it, a retry could create a duplicate, so there would be none.
- **No retry** on other `4xx` errors, because they mean bad data or credentials.
- **Failed leads are not queued.** They must be added to the CRM by hand from the enquiry email. The email does not include the `submissionId`, so match on name, phone and time.

---

## 11. Testing plan

Use dummy data only. Automated tests run against the local stand-in CRM, never the real one.

### Dummy enquiries

| Case | Form | Data |
|---|---|---|
| A1 | Contact | Test Customer, `test.contact@example.com`, `+971 50 000 0001`, subject "Test subject", message "Dummy message" |
| A2 | Contact | Required fields only |
| B1 | Property enquiry | Test Buyer, `test.enquiry@example.com`, `+971 50 000 0002`, `off-plan`, `dubai`, `apartment`, 1,500,000–3,000,000, from `?property=sobha-central` |
| B2 | Property enquiry | Required fields only, budget slider untouched, no property |
| B3 | Property enquiry | `?property=does-not-exist` |
| C1 | Brochure | Test Reader, `test.brochure@example.com`, `+971 50 000 0003`, property ID `1` |
| C2 | Brochure | Property ID `18`, which has no PDF |

### Automated checks

- [ ] Flag missing, empty, `false` or `TRUE`: nothing reaches the CRM
- [ ] Flag `true` with settings missing: `503`, nothing sent
- [ ] A1–C2 each arrive once, with the correct fields
- [ ] Property details come from the server; an unknown ID or slug is handled safely
- [ ] Untouched budget is marked as such
- [ ] Invalid email, short phone, unknown field, unknown `formType`: `400`
- [ ] Wrong origin `403`, GET `405`, large body `413`, non-JSON `415`
- [ ] Anti-spam field filled in: `202`, nothing sent
- [ ] Same `submissionId` twice: one lead
- [ ] CRM returns `400`, `401`, `429`, `500`, times out or is offline: handled, with no personal data in logs

### Browser checks

- [ ] All three forms look identical to today on desktop and at 375 px
- [ ] EmailJS receives exactly the same parameters as before
- [ ] CRM offline or slow: the visitor still sees success at normal speed
- [ ] EmailJS failing: the error screen and "Try Again" work, with the same `submissionId`
- [ ] Brochure still downloads
- [ ] Anti-spam field cannot be reached by keyboard or screen reader and is not filled by autofill
- [ ] Browser files contain no CRM address or credential
- [ ] `npm run lint` and `npm run build` pass

### CRM sandbox checks (after the contract)

- [ ] A1–C2 appear correctly in the CRM test environment
- [ ] CRM team confirms the mapping in writing
- [ ] Test leads deleted

Browser tests will block the EmailJS request where possible. Any test that sends a real email will be agreed with your team first.

---

## 12. Production deployment plan

Merging to `main` publishes the site automatically, so each merge needs your approval.

| Phase | Work | Needs |
|---|---|---|
| 0 | Decisions in section 1; CRM contract received | You and the CRM team |
| 1 | Build the route, checks, internal lead and tests on a branch, using the stand-in CRM | Your approval |
| 2 | Write the mapper and client; test with the CRM sandbox on a Preview deployment | Contract and test credentials |
| 3 | Merge to production **with the flag off**; confirm forms and emails work as before | Your approval |
| 4 | Add live credentials and the firewall rule; set the flag to `true`; redeploy; send one dummy enquiry per form | Your **separate** approval for live delivery |
| 5 | For two weeks, compare enquiry emails with CRM leads daily | Your team |

Preview deployments need a Vercel sign-in, so testers need access to the project.

**Before going live**

- [ ] Every item in the testing plan has passed
- [ ] Privacy Policy decision completed
- [ ] Vercel plan decision completed
- [ ] Credentials entered by you, as Sensitive, for Production only
- [ ] A named person checks for failed leads

**Turning it off**

1. **Fastest:** add a firewall rule in Vercel blocking `/api/crm/enquiries`. No deployment is needed, and forms and emails keep working.
2. **Standard:** set `CRM_INTEGRATION_ENABLED` to `false` and redeploy.
3. **Full:** use Vercel's Instant Rollback. On Hobby, this can only return to the immediately previous deployment, and it restores that deployment's settings.

If a credential may have leaked, ask the CRM team to revoke it first, then turn the integration off.

---

## Approval

Implementation starts only after you approve this plan. Phase 1 can begin without the CRM contract; phase 2 cannot. Live delivery needs a separate approval at phase 4.
