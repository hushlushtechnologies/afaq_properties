# CRM Integration: Setup and Operation

For the website team. It covers running, testing, switching on and switching off the CRM relay. The document for the CRM team is `CRM-INTEGRATION-HANDOVER.md`.

**Current state:** the relay and test queue are in the live website's code, switched **off**. The CRM team completed the Preview test on 23 December 2026: three dummy enquiries were collected and acknowledged. On production, the connection check is on and real enquiries are **off**. The separate production test queue is on the branch `feature/crm-production-test-queue`. See [Going live](#going-live).

## How it works

Each form sends its EmailJS email as before. It also posts a copy to `POST /api/crm/enquiry` without waiting for the reply, so CRM problems never reach the visitor.

| File | Purpose |
|---|---|
| `src/app/api/crm/enquiry/route.ts` | Receives enquiries from the forms |
| `src/app/api/crm/pending/route.ts` | The CRM collects queued enquiries here |
| `src/app/api/crm/ack/route.ts` | The CRM confirms what it has stored here |
| `src/lib/crm/queue/contract.ts` | Official request and reply format of those two endpoints |
| `src/lib/crm/queue/canonical.ts` | Converts an enquiry to the CRM's v2 format |
| `src/lib/crm/queue/store.ts` | The queue itself, in Upstash Redis |
| `src/lib/crm/queue/encryption.ts` | Encrypts each enquiry before it is stored |
| `src/lib/crm/queue/access.ts` | Credential and rate-limit checks |
| `src/lib/crm/config.ts` | Reads the settings and decides the mode |
| `src/lib/crm/contract.ts` | Format for sending directly to a CRM. Not used today |
| `src/lib/crm/client.ts` | Sends the request, with an 8-second timeout |
| `src/lib/crm/mapper.ts` | Turns any form into one normalized enquiry |
| `src/lib/crm/validation.ts` | Checks incoming data, reusing the forms' schemas |
| `src/lib/crm/guards.ts` | Origin, size, rate-limit, duplicate and dummy-email checks |
| `src/lib/crm/types.ts` | TypeScript types |
| `src/hooks/useCrmRelay.ts` | Used by the three forms |
| `src/components/ui/HoneypotField.tsx` | Hidden anti-spam field |

## Settings

| Variable | Default | Meaning |
|---|---|---|
| `CRM_INTEGRATION_ENABLED` | `false` | Only the exact value `true` turns the relay on |
| `CRM_TEST_MODE` | `true` | Only the exact value `false` allows live mode |
| `CRM_API_URL` | Empty | The API address from the CRM team. The preview website is not the API |
| `CRM_LIVE_ENQUIRIES` | `false` | Only the exact value `true` lets the live queue store real enquiries. Has no effect in test mode |
| `CRM_API_KEY` | Empty | Secret shared with the CRM. For the queue: 64 hex characters. On production it opens the live queue only |
| `CRM_TEST_API_KEY` | Empty | Production only. Secret shared with the CRM, 64 hex characters, different from the other two. It opens the production test queue only |
| `UPSTASH_REDIS_REST_URL` | Empty | Database address. Filling it in turns on the queue |
| `UPSTASH_REDIS_REST_TOKEN` | Empty | Database secret |
| `CRM_QUEUE_ENCRYPTION_KEY` | Empty | Secret, 64 hex characters, different from `CRM_API_KEY`. Never share it |

These combine into three modes:

| Mode | Settings | What happens |
|---|---|---|
| **Disabled** | Enabled is not `true` | Emails only. The relay replies `disabled` without reading the enquiry |
| **Test** | Enabled `true`, test mode anything except `false` | Only dummy email addresses are processed; real customers are skipped |
| **Live** | Enabled `true`, test mode `false` | Production only. Dummy enquiries go to the production test queue if `CRM_TEST_API_KEY` is set, and real ones to the live queue only with `CRM_LIVE_ENQUIRIES=true` |

In test mode with the `UPSTASH_…` settings, dummy enquiries go to the [test queue](#test-queue), and `CRM_API_URL` must be empty. Without them, the destination depends on `CRM_API_URL`:

- **Empty:** delivery is simulated and nothing is sent.
- **An address on your own computer:** sent to the mock CRM.
- **Any other address:** sent only once the official contract and a key are in place.

Dummy addresses are those ending in `example.com`, `example.net`, `example.org`, `.test`, `.example` or `.invalid`. The test queue also requires the name to start with `TEST`. Nothing in the browser can change the mode.

## Local setup

1. Copy the CRM lines from `.env.example` into your existing `.env.local`. Do not overwrite the file, or you will lose your EmailJS settings.
2. Leave `CRM_INTEGRATION_ENABLED=false` for normal work.
3. Restart `npm run dev` after any change to `.env.local`.

`.env.local` is ignored by Git. `.env.example` is saved in Git, so never put real values in it.

## Mock testing

**Automated tests.** These use the production build, start their own mock CRM and send no emails:

```powershell
npm run build
```

```powershell
npm run test:crm
```

**By hand.** Start the mock CRM, which prints each enquiry it receives:

```powershell
node tests/crm/mock-crm.mjs
```

Set these in `.env.local`, then start the website in a second terminal:

```text
CRM_INTEGRATION_ENABLED=true
CRM_TEST_MODE=true
CRM_API_URL=http://127.0.0.1:4999/mock-leads
```

Submit a form using an address such as `test@example.com`. To see how failures are handled, start the address with `reject`, `broken`, `login`, `moved`, `dropped` or `slow`, for example `broken@example.com`.

> **Submitting a form by hand sends a real EmailJS email to the team,** even in test mode. Tell them first, and put "TEST" in the name.

Set `CRM_INTEGRATION_ENABLED=false` when you finish.

## Test queue

Dummy enquiries wait, encrypted, in a free Upstash Redis database until the CRM collects and acknowledges them. Section 15 of the handover document has the full format.

**Trying it on your computer**, without an Upstash account. Start the stand-in database:

```powershell
node tests/crm/mock-upstash.mjs
```

Then set `CRM_INTEGRATION_ENABLED=true`, `CRM_API_KEY`, `CRM_QUEUE_ENCRYPTION_KEY` and the two `UPSTASH_…` values it prints in `.env.local`, and start the website. Submitting a form by hand still sends a real email.

### 1. Create the database (website owner)

1. Sign up at https://upstash.com and create a **free** Redis database. Do not add a payment card. Choose a US East region, close to the website's servers.
2. Open its REST API details. You need the URL and the standard token, not the read-only one.

The free database is deleted after about 30 days without use, following warning emails.

### 2. Create the two secrets (website owner)

Run this twice, once for `CRM_API_KEY` (the CRM's test key) and once for `CRM_QUEUE_ENCRYPTION_KEY`. It uses a secure random generator and copies the secret without showing it. Paste it into Vercel straight away, and save the CRM's key in a password manager:

```powershell
node -e "process.stdout.write(require('crypto').randomBytes(32).toString('hex'))" | Set-Clipboard
```

### 3. Add the settings in Vercel (website owner)

Under **Settings → Environment Variables**, choose **Preview only**, limited to the branch `test/crm-queue-contract`:

| Variable | Value | Sensitive |
|---|---|---|
| `CRM_INTEGRATION_ENABLED` | `true` | No |
| `CRM_TEST_MODE` | `true` | No |
| `CRM_API_KEY` | First secret | Yes |
| `CRM_QUEUE_ENCRYPTION_KEY` | Second secret | Yes |
| `UPSTASH_REDIS_REST_URL` | From Upstash | No |
| `UPSTASH_REDIS_REST_TOKEN` | From Upstash | Yes |

Never add these to Production. It needs its own database and secrets, and the test queue refuses to run there.

### 4. Deploy and share

1. In **Settings → Deployment Protection**, create a **Protection Bypass for Automation** secret. Keep Vercel's sign-in protection switched on.
2. Redeploy the branch's newest Preview deployment, so it picks up the settings. Do not promote it to production.
3. Give the CRM team `CRM_API_KEY` and the bypass secret through a password manager's one-time sharing link, not email, chat or Git. Never share the other secrets.
4. The bypass secret opens **every** test deployment of this project, so delete it when testing ends.

### 5. Test together

1. Tell your team to expect test emails. Open https://afaq-properties-git-test-crm-queue-contract-hush-lushs-projects.vercel.app, signed in to Vercel, and submit each form with a name such as `TEST Contact` and the address `test@example.com`.
2. The CRM team collects the three enquiries, checks the fields and acknowledges them.

### Changing or cancelling secrets

- **`CRM_API_KEY`:** replace it in Vercel, redeploy and send the CRM team the new one. The old deployment still accepts the old key, so delete that deployment if the key leaked.
- **`CRM_QUEUE_ENCRYPTION_KEY`:** enquiries stored with the old key become unreadable and expire within 7 days.
- **Upstash token:** reset it in Upstash, then update Vercel and redeploy.

### Closing the test

Set `CRM_INTEGRATION_ENABLED=false` for Preview and redeploy, delete the bypass secret, and delete the Upstash database.

## Sending directly to a CRM

Not planned: the CRM's hosting requires a sign-in, so it collects from the queue instead. If that changes:

1. In `src/lib/crm/contract.ts`, replace `null` in `officialCrmContract` with an object that has:
   - `buildRequest`: the CRM's field names, authentication headers and, if supported, `submissionId` as the idempotency key.
   - `isDelivered`: returns `true` only for the CRM's documented success response.
2. If the CRM needs something other than one fixed key, such as OAuth tokens, extend `config.ts` as well.
3. Add tests for the new format.
4. If the CRM supports idempotency, consider adding one retry in `client.ts`.

## Credentials in Vercel

1. Open the `afaq-properties` project, then **Settings → Environment Variables**.
2. Add `CRM_API_KEY` as a **Sensitive** variable. The website owner should enter it personally.
3. Use different credentials for Preview and Production.
4. Redeploy. Changes apply only to new deployments.

Never put the key in code, documents, chat or email, and never add `NEXT_PUBLIC_` to a CRM variable name: that would publish it to every visitor.

## Production deployment

Merging to `main` publishes the website automatically.

1. Get the owner's approval to merge.
2. Check that Production has no CRM variables, or `CRM_INTEGRATION_ENABLED=false`.
3. Merge, then confirm all three forms still send their emails.

## Going live

Needs the owner's **separate** approval. The live queue is a second mode of the same queue. It is off by default and runs only on the production website.

| Stage | Production settings | What happens |
|---|---|---|
| **Off** | None | Endpoints return `404`. Emails only |
| **1. Connection check** | `CRM_INTEGRATION_ENABLED=true`, `CRM_TEST_MODE=false`, the four queue settings and `CRM_TEST_API_KEY` | The CRM can connect. Dummy enquiries go to the production test queue; real customers are skipped |
| **2. Live** | Stage 1, plus `CRM_LIVE_ENQUIRIES=true` | Every valid real enquiry is also stored, in the live queue |

Production has two queues at the same addresses. The credential alone decides which one opens:

| | Production test queue | Live queue |
|---|---|---|
| Credential | `CRM_TEST_API_KEY` | `CRM_API_KEY` |
| Stores | Dummy enquiries only: a name starting with `TEST` and an address such as `@example.com` | Everything else, only with `CRM_LIVE_ENQUIRIES=true` |
| Names in the database | `crm:production-test:…` | `crm:live:…` |

Neither credential can read or acknowledge the other queue's enquiries. Without `CRM_TEST_API_KEY`, dummy enquiries are skipped. All queues can share one database, because their entries use different names.

### Before stage 1

- [ ] This code is merged and published, with the owner's approval
- [ ] Upstash database for production. If the test database is reused, reset its token first. A free database is deleted when unused for about 30 days
- [ ] New `CRM_API_KEY`, `CRM_TEST_API_KEY` and `CRM_QUEUE_ENCRYPTION_KEY`, all different, created as in [Test queue](#test-queue), step 2
- [ ] Only `CRM_TEST_API_KEY` sent to the CRM team, by one-time link. No bypass secret is needed

### Stage 1: connection check

1. Add the settings for **Production only**. Leave `CRM_API_URL` and `CRM_LIVE_ENQUIRIES` out. Redeploy.
2. The CRM team calls `https://www.afaqalmanzilproperties.com/api/crm/pending` with only the `Authorization` header and the test key, and should receive `{"items":[]}`.
3. Submit the three forms with `TEST` names and `@example.com` addresses. The CRM collects and acknowledges them.
4. Ask for the CRM's automatic requests to run for a day, and check that Vercel's bot protection does not block them.

### Before stage 2

- [ ] The live queue is empty, and `CRM_API_KEY` was never shared in chat or email. If it was, replace it
- [ ] CRM team received `CRM_API_KEY` by one-time link
- [ ] CRM team confirmed the mapping, the `422` reply and how often it collects
- [ ] Owner accepts the 7-day retention and the limit of 500 waiting enquiries
- [ ] Privacy Policy mentions the CRM and the queue, after a legal check
- [ ] Hosting plan reviewed: the project is on Vercel Hobby, which is for personal or non-commercial use
- [ ] Firewall rule added (below)
- [ ] Someone is responsible for checking failed leads
- [ ] Owner and CRM team agreed the activation in writing

### Stage 2: live

1. Set `CRM_LIVE_ENQUIRIES=true` for **Production only** and redeploy.
2. Compare enquiry emails with CRM leads daily for two weeks. An enquiry whose phone number has fewer than 7 or more than 15 digits is refused by the CRM's format: the email arrives, and the log shows `"outcome":"invalid"`.

**To pause,** set `CRM_LIVE_ENQUIRIES=false` and redeploy. New real enquiries are no longer stored, and the CRM can still collect those already waiting.

**Firewall rule.** The relay allows 10 requests per 10 minutes from one IP address, but each server instance counts separately. In Vercel, also add a rate-limiting rule under **Firewall** for the path `/api/crm/enquiry`: 10 requests, 10-minute window, counted by IP address. Hobby allows one such rule.

## Switching it off

1. **Fastest:** add a Vercel firewall rule that denies `/api/crm/enquiry`. No deployment is needed. Forms and emails keep working.
2. **Standard:** set `CRM_INTEGRATION_ENABLED=false` for Production and redeploy.
3. **Remove the code:** use Vercel's Instant Rollback. On Hobby this returns only to the previous deployment.

If a credential may have leaked, ask the CRM team to revoke it first.

## Monitoring

Each delivery attempt writes one `[crm]` log line with the submission ID, form, mode, result, status code and duration. Names, contact details, messages and credentials are never logged.

- `[crm] queue`, `[crm] pending` and `[crm] ack` lines show what was stored, collected and acknowledged. `unreadable` above 0 means the encryption key was changed.
- Failed enquiries are **not** retried. The enquiry email is the backup record.
- Vercel Hobby keeps logs for 1 hour, and Pro for 1 day.

## Known limits

- **Duplicates:** the test queue prevents them fully. Without it, the relay remembers submission IDs for 1 hour in server memory, which is not shared between instances. Full protection needs the CRM to support idempotency.
- **Timeouts:** the CRM may have saved a lead even though its reply came too late, so a retry could create a duplicate.
- **Spam emails:** the relay's checks protect the CRM only. EmailJS is called directly from the browser, as before.
- **Location:** the website's server functions run in Washington, D.C., so customer data passes through the USA on its way to the CRM.
