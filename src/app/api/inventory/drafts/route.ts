import { replyWithComparison } from "@/lib/inventory/comparison-reply";

export const dynamic = "force-dynamic";
export const maxDuration = 15;

/** Preview only: the CRM's private drafts against our own list. */
export const GET = () => replyWithComparison("drafts");
