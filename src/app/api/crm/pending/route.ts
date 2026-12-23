import { fail, openQueue, reply } from "@/lib/crm/queue/access";
import { readPending } from "@/lib/crm/queue/store";

export const dynamic = "force-dynamic";
export const maxDuration = 15;

/** Lets the CRM collect queued enquiries. Collecting removes nothing. */
export async function GET(request: Request) {
  const access = openQueue(request);
  if ("refusal" in access) return access.refusal;
  const { settings, contract } = access;

  const limit = contract.readLimit(request);
  if (limit === null) return fail("invalid_request", 400);

  try {
    const { submissions, unreadable } = await readPending(settings, limit);
    console.info(
      "[crm] pending",
      JSON.stringify({
        namespace: settings.namespace,
        returned: submissions.length,
        unreadable,
      }),
    );
    return reply(contract.pendingReply(submissions));
  } catch {
    console.error("[crm] pending: queue store unavailable");
    return fail("queue_unavailable", 503);
  }
}
