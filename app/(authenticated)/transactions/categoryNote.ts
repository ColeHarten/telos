import { hasPlaidTransferLabel, isLoanMovement } from "@/lib/transfers";
import type { Transaction } from "@/lib/types/types";

/** A short note on why an uncategorized transaction needs no category. Null once it has one. */
export function categoryNote(tx: Transaction): string | null {
  if (tx.categoryId) return null;
  if (tx.hidden) return "Hidden from budgets";
  if (tx.transferPairId) return "Transfer between your accounts";
  if (isLoanMovement(tx)) return "Card or loan payment (a transfer)";
  if (hasPlaidTransferLabel(tx)) return "The bank calls this a transfer";
  return null;
}
