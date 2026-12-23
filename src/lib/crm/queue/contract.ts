import "server-only";

import { z } from "zod";
import type { CrmQueueContract } from "@/lib/crm/types";

/**
 * BLOCKED: waiting for the CRM team to confirm the exact request and reply
 * formats of /api/crm/pending and /api/crm/ack.
 *
 * While this is null, both endpoints reply 503 on every deployed website. The
 * CRM team's document of 23 December 2026 describes how they should behave,
 * but not the names of the JSON fields. Once those are confirmed, correct the
 * draft below if needed and assign it here.
 */
export const officialQueueContract: CrmQueueContract | null = null;

const MAX_LIMIT = 25;
const MAX_ACK_IDS = 100;
const ackRequest = z.strictObject({
  submissionIds: z.array(z.unknown()).min(1).max(MAX_ACK_IDS),
});

/** Our proposal. Used only with a test database running on this computer. */
export const draftQueueContract: CrmQueueContract = {
  getCredential: (request) =>
    /^Bearer (\S+)$/i.exec(request.headers.get("authorization") ?? "")?.[1] ??
    null,
  readLimit: (request) => {
    const raw = new URL(request.url).searchParams.get("limit");
    if (raw === null) return MAX_LIMIT;
    const limit = /^\d{1,3}$/.test(raw) ? Number(raw) : 0;
    return limit >= 1 && limit <= MAX_LIMIT ? limit : null;
  },
  pendingReply: (submissions) => ({ submissions }),
  readAckIds: (body) => {
    const parsed = ackRequest.safeParse(body);
    return parsed.success ? parsed.data.submissionIds : null;
  },
  ackReply: (acknowledged, rejected) => ({ acknowledged, rejected }),
};
