// Pure scheduling policy. Completing one event must not consume a later one.
export type JobOutcome = { status: "synced"; more: boolean } |
  { status: "in_progress" | "failed" | "needs_reauth" | "other_env" | "removed" };

export function nextJobStep(result: JobOutcome, original: string, current: string | undefined) {
  if (!current) return "stop";
  if (original !== current) return "newer";
  switch (result.status) {
    case "synced": return result.more ? "continue" : "finish";
    case "removed": case "needs_reauth": return "finish";
    case "in_progress": return "wait";
    case "failed": case "other_env": return "defer";
  }
}
