import "server-only";

import { z } from "zod";
import type { CrmQueueContract } from "@/lib/crm/types";

const MAX_LIMIT = 25;
const MAX_ACK_IDS = 100;
const ackRequest = z.strictObject({
  submissionIds: z.array(z.unknown()).min(1).max(MAX_ACK_IDS),
});

/**
 * The format the CRM team confirmed for /api/crm/pending and /api/crm/ack.
 *
 * Not yet confirmed: the reply when some IDs are rejected. Theirs only says to
 * report the failure, so it is an error status and never looks like success.
 */
export const officialQueueContract: CrmQueueContract = {
  getCredential: (request) =>
    /^Bearer ([0-9a-f]{64})$/i.exec(
      request.headers.get("authorization") ?? "",
    )?.[1] ?? null,
  readLimit: (request) => {
    const raw = new URL(request.url).searchParams.get("limit");
    if (raw === null) return MAX_LIMIT;
    const limit = /^\d{1,3}$/.test(raw) ? Number(raw) : 0;
    return limit >= 1 && limit <= MAX_LIMIT ? limit : null;
  },
  pendingReply: (items) => ({ items }),
  readAckIds: (body) => {
    const parsed = ackRequest.safeParse(body);
    return parsed.success ? parsed.data.submissionIds : null;
  },
  ackReply: (acknowledged, rejected) =>
    rejected.length === 0
      ? { status: 200, body: { acknowledged } }
      : {
          status: 422,
          body: {
            status: "error",
            code: "rejected_ids",
            acknowledged,
            rejected,
          },
        },
};
