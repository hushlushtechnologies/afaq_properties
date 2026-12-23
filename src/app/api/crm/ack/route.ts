import { z } from "zod";
import { isJson, readLimitedBody } from "@/lib/crm/guards";
import { fail, openQueue, reply } from "@/lib/crm/queue/access";
import { acknowledge } from "@/lib/crm/queue/store";

export const maxDuration = 15;

const submissionId = z.uuid();

/** Lets the CRM confirm which enquiries it has stored. */
export async function POST(request: Request) {
  const access = openQueue(request);
  if ("refusal" in access) return access.refusal;
  const { settings, contract } = access;

  if (!isJson(request)) return fail("unsupported_media_type", 415);
  const text = await readLimitedBody(request);
  if (text === null) return fail("payload_too_large", 413);

  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return fail("invalid_json", 400);
  }
  const given = contract.readAckIds(json);
  if (given === null) return fail("invalid_request", 400);

  // A badly formed ID is reported back without affecting the valid ones.
  const valid = new Set<string>();
  const malformed: unknown[] = [];
  for (const id of given) {
    const parsed = submissionId.safeParse(id);
    if (parsed.success) valid.add(parsed.data);
    else malformed.push(id);
  }

  try {
    const result = await acknowledge(settings, [...valid]);
    console.info(
      "[crm] ack",
      JSON.stringify({
        namespace: settings.namespace,
        acknowledged: result.acknowledged,
        unknown: result.unknown.length,
        malformed: malformed.length,
      }),
    );
    const { status, body } = contract.ackReply(result.acknowledged, [
      ...result.unknown,
      ...malformed,
    ]);
    return reply(body, status);
  } catch {
    console.error("[crm] ack: queue store unavailable");
    return fail("queue_unavailable", 503);
  }
}
