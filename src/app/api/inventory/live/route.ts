import { replyWithComparison } from "@/lib/inventory/comparison-reply";

export const dynamic = "force-dynamic";
export const maxDuration = 15;

/** Preview only: the CRM's published list against our own, before it is used. */
export const GET = () => replyWithComparison("live");
