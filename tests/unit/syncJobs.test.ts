import { describe, expect, it } from "vitest";
import { nextJobStep } from "@/lib/reliability/syncJobs";

describe("durable bank changes", () => {
  it("does not clear work received during a successful sync", () => {
    expect(nextJobStep({ status: "synced", more: false }, "a", "b")).toBe("newer");
    expect(nextJobStep({ status: "synced", more: false }, "a", "a")).toBe("finish");
  });
  it("retains busy, partial, and failed work", () => {
    expect(nextJobStep({ status: "in_progress" }, "a", "a")).toBe("wait");
    expect(nextJobStep({ status: "synced", more: true }, "a", "a")).toBe("continue");
    expect(nextJobStep({ status: "failed" }, "a", "a")).toBe("defer");
  });
  it("does not keep polling a removed bank or one needing user action", () => {
    expect(nextJobStep({ status: "removed" }, "a", undefined)).toBe("stop");
    expect(nextJobStep({ status: "needs_reauth" }, "a", "a")).toBe("finish");
  });
});
