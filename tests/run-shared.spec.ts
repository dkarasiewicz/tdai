import { describe, expect, it } from "vitest";

import { formatProgressLine } from "../src/commands/run-shared.js";
import type { RunProgressEvent } from "../src/types/run-options.js";

describe("formatProgressLine", () => {
  it("formats one-line progress output with details", () => {
    const event: RunProgressEvent = {
      runId: "2026-02-10-run-abcdef",
      stage: "stage2",
      status: "warning",
      message: "line1\nline2",
      timestamp: "2026-02-10T17:17:24.615Z",
      iteration: 2,
      maxIterations: 8,
      exitCode: 1,
      elapsedMs: 12_300,
      heartbeat: true,
    };

    const line = formatProgressLine(event);

    expect(line).toContain("[tdai][17:17:24][abcdef][stage2][iter 2/8]");
    expect(line).toContain("line1 line2");
    expect(line).toContain("warn");
    expect(line).toContain("heartbeat");
    expect(line).toContain("exit=1");
    expect(line).toContain("12s");
    expect(line.includes("\n")).toBe(false);
  });
});
