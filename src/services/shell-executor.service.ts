import { Injectable } from "@nestjs/common";
import { spawn } from "node:child_process";

export interface ShellExecutionOptions {
  cwd: string;
  timeoutMs?: number;
  maxOutputChars?: number;
  env?: NodeJS.ProcessEnv;
  signal?: AbortSignal;
}

export interface ShellExecutionResult {
  output: string;
  exitCode: number | null;
  truncated: boolean;
}

@Injectable()
export class ShellExecutorService {
  async run(command: string, options: ShellExecutionOptions): Promise<ShellExecutionResult> {
    const timeoutMs = options.timeoutMs ?? 120_000;
    const maxOutputChars = options.maxOutputChars ?? 50_000;

    return new Promise<ShellExecutionResult>((resolve) => {
      const child = spawn("/bin/bash", ["-lc", command], {
        cwd: options.cwd,
        env: options.env ?? process.env,
      });

      let output = "";
      let truncated = false;
      let timedOut = false;
      let aborted = false;

      const append = (chunk: Buffer): void => {
        if (truncated) {
          return;
        }

        output += chunk.toString("utf8");
        if (output.length > maxOutputChars) {
          output = output.slice(0, maxOutputChars);
          truncated = true;
        }
      };

      child.stdout.on("data", append);
      child.stderr.on("data", append);

      const abortHandler = (): void => {
        aborted = true;
        child.kill("SIGKILL");
      };
      options.signal?.addEventListener("abort", abortHandler, { once: true });

      const timeout = setTimeout(() => {
        timedOut = true;
        child.kill("SIGKILL");
      }, timeoutMs);

      child.on("close", (exitCode) => {
        clearTimeout(timeout);
        options.signal?.removeEventListener("abort", abortHandler);

        const timeoutLine = timedOut ? "\n[tdai] Command timed out and was terminated." : "";
        const abortLine = aborted ? "\n[tdai] Command aborted by user." : "";
        const truncationLine = truncated
          ? "\n[tdai] Output truncated due to max output size limit."
          : "";

        resolve({
          output: `${output}${timeoutLine}${abortLine}${truncationLine}`,
          exitCode: aborted ? 130 : timedOut ? 124 : exitCode,
          truncated,
        });
      });

      child.on("error", (error) => {
        clearTimeout(timeout);
        options.signal?.removeEventListener("abort", abortHandler);
        resolve({
          output: `[tdai] Failed to execute command: ${error.message}`,
          exitCode: 127,
          truncated: false,
        });
      });
    });
  }
}
