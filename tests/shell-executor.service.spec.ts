import { describe, expect, it } from "vitest";

import { ShellExecutorService } from "../src/services/shell-executor.service.js";

describe("ShellExecutorService", () => {
  it("aborts a running command when signal is aborted", async () => {
    const executor = new ShellExecutorService();
    const controller = new AbortController();

    const promise = executor.run("sleep 5", {
      cwd: process.cwd(),
      timeoutMs: 10_000,
      signal: controller.signal,
    });

    setTimeout(() => {
      controller.abort();
    }, 100);

    const result = await promise;

    expect(result.exitCode).toBe(130);
    expect(result.output).toContain("Command aborted by user");
  });
});
