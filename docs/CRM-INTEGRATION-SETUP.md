# CRM Integration: Setup and Operation

For the website team. It covers running, testing, switching on and switching off the CRM relay. The document for the CRM team is `CRM-INTEGRATION-HANDOVER.md`.

**Current state:** built, tested locally and **off**. Live delivery is blocked until the CRM team supplies its API contract.

## How it works

Each form sends its EmailJS email as before. It also posts a copy to `POST /api/crm/enquiry` without waiting for the reply, so CRM problems never reach the visitor.

| File | Purpose |
|---|---|
| `src/app/api/crm/enquiry/route.ts` | The endpoint |
| `src/lib/crm/config.ts` | Reads the settings and decides the mode |
| `src/lib/crm/contract.ts` | **The CRM's API format goes here** |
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
| `CRM_API_KEY` | Empty | Secret credential from the CRM team |

These combine into three modes:

| Mode | Settings | What happens |
|---|---|---|
| **Disabled** | Enabled is not `true` | Emails only. The relay replies `disabled` without reading the enquiry |
| **Test** | Enabled `true`, test mode anything except `false` | Only dummy email addresses are processed; real customers are skipped |
| **Live** | Enabled `true`, test mode `false` | Every valid enquiry goes to the CRM. Refused until the contract is added |

In test mode, the destination depends on `CRM_API_URL`:

- **Empty:** delivery is simulated and nothing is sent.
- **An address on your own computer:** sent to the mock CRM.
- **Any other address:** sent only once the official contract and a key are in place.

Dummy addresses are those ending in `example.com`, `example.net`, `example.org`, `.test`, `.example` or `.invalid`. Nothing in the browser can change the mode.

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

## Adding the official CRM contract

Do this only once the CRM team has answered section 13 of the handover document.

1. In `src/lib/crm/contract.ts`, replace `null` in `officialCrmContract` with an object that has:
   - `buildRequest`: the CRM's field names, authentication headers and, if supported, `submissionId` as the idempotency key.
   - `isDelivered`: returns `true` only for the CRM's documented success response.
2. If the CRM needs something other than one fixed key, such as OAuth tokens, extend `config.ts` as well.
3. Add tests for the new format.
4. If the CRM supports idempotency, consider adding one retry in `client.ts`.

## Testing with the CRM's test environment

1. Get test credentials through a secure channel. Never use a CRM administrator account.
2. In Vercel, add the four variables for **Preview only**, with `CRM_TEST_MODE=true`.
3. Push the branch and open its Preview deployment. Testers need access to the Vercel project.
4. Submit one dummy enquiry from each form and check the CRM received it correctly.
5. Ask the CRM team to confirm the mapping in writing and delete the test leads.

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

Needs the owner's **separate** approval. Check first:

- [ ] Official contract added and tested in the CRM's test environment
- [ ] CRM team confirmed the mapping
- [ ] Privacy Policy mentions the CRM, after a legal check
- [ ] Hosting plan reviewed: the project is on Vercel Hobby, which is for personal or non-commercial use
- [ ] Firewall rule added (below)
- [ ] Someone is responsible for checking failed leads

Then:

1. Add the live `CRM_API_URL` and `CRM_API_KEY` for Production.
2. Set `CRM_INTEGRATION_ENABLED=true` and `CRM_TEST_MODE=false` for Production.
3. Redeploy.
4. Submit one test enquiry per form, and confirm both the email and the CRM lead. Live mode forwards every valid enquiry, so delete these leads afterwards.
5. Compare enquiry emails with CRM leads daily for two weeks.

**Firewall rule.** The relay allows 10 requests per 10 minutes from one IP address, but each server instance counts separately. In Vercel, also add a rate-limiting rule under **Firewall** for the path `/api/crm/enquiry`: 10 requests, 10-minute window, counted by IP address. Hobby allows one such rule.

## Switching it off

1. **Fastest:** add a Vercel firewall rule that denies `/api/crm/enquiry`. No deployment is needed. Forms and emails keep working.
2. **Standard:** set `CRM_INTEGRATION_ENABLED=false` for Production and redeploy.
3. **Remove the code:** use Vercel's Instant Rollback. On Hobby this returns only to the previous deployment.

If a credential may have leaked, ask the CRM team to revoke it first.

## Monitoring

Each delivery attempt writes one `[crm]` log line with the submission ID, form, mode, result, status code and duration. Names, contact details, messages and credentials are never logged.

- Failed leads are **not** retried or saved. Add them to the CRM by hand from the enquiry email.
- Vercel Hobby keeps logs for 1 hour, and Pro for 1 day.

## Known limits

- **Duplicates:** the relay remembers submission IDs for 1 hour in server memory, which is not shared between instances. Full protection needs the CRM to support idempotency.
- **Timeouts:** the CRM may have saved a lead even though its reply came too late, so a retry could create a duplicate.
- **Spam emails:** the relay's checks protect the CRM only. EmailJS is called directly from the browser, as before.
- **Location:** the website's server functions run in Washington, D.C., so customer data passes through the USA on its way to the CRM.
