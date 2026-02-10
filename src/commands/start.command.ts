import { Injectable } from "@nestjs/common";
import { createInterface } from "node:readline/promises";
import { stdin as input, stdout as output } from "node:process";
import { Command, CommandRunner, Option } from "nest-commander";

import type { RunCommandOptions } from "../types/run-options.js";
import { TdaiOrchestratorService } from "../services/tdai-orchestrator.service.js";
import {
  buildRunRequest,
  DEFAULT_MAX_ITERATIONS,
  DEFAULT_MODEL,
  DEFAULT_TIMEOUT_MS,
  parsePositiveInt,
  printProgressEvent,
  printRunResult,
} from "./run-shared.js";
import { runInkSession } from "../tui/TdaiApp.js";

@Command({
  name: "start",
  arguments: "[goal...]",
  description: "Start interactive TDAI session and run multiple goals in sequence.",
  options: { isDefault: true },
})
@Injectable()
export class StartCommand extends CommandRunner {
  public constructor(private readonly orchestrator: TdaiOrchestratorService) {
    super();
  }

  public override async run(passedParams: string[], options: RunCommandOptions): Promise<void> {
    const sessionOptions = this.buildSessionOptions(options);
    const initialGoal = options.goal?.trim() || passedParams.join(" ").trim();

    if (this.isInteractiveTerminal()) {
      const exitCode = await runInkSession({
        orchestrator: this.orchestrator,
        sessionOptions,
        initialGoal,
      });

      if (exitCode !== 0) {
        process.exitCode = exitCode;
      }

      return;
    }

    await this.runPlainSession(sessionOptions, initialGoal);
  }

  @Option({
    flags: "-g, --goal [goal]",
    description: "Initial goal to execute before prompting for more.",
  })
  private parseGoal(value: string): string {
    return value;
  }

  @Option({
    flags: "-p, --path [path]",
    description: "Target project path for all goals in this session.",
  })
  private parsePath(value: string): string {
    return value;
  }

  @Option({
    flags: "-t, --test-command [command]",
    description: "Optional explicit test command shared across session runs.",
  })
  private parseTestCommand(value: string): string {
    return value;
  }

  @Option({
    flags: "-i, --max-iterations [number]",
    description: "Max implementation iterations for each run.",
  })
  private parseMaxIterations(value: string): number {
    return parsePositiveInt(value, "--max-iterations");
  }

  @Option({
    flags: "--apply",
    description: "Apply successful sandbox changes back to the source project.",
  })
  private parseApply(): boolean {
    return true;
  }

  @Option({
    flags: "--keep-sandbox",
    description: "Keep sandbox folder after each run.",
  })
  private parseKeepSandbox(): boolean {
    return true;
  }

  @Option({
    flags: "-m, --model [model]",
    description: `LLM model name (default: ${DEFAULT_MODEL}).`,
  })
  private parseModel(value: string): string {
    return value;
  }

  @Option({
    flags: "--timeout-ms [ms]",
    description: "Shell command timeout in milliseconds.",
  })
  private parseTimeoutMs(value: string): number {
    return parsePositiveInt(value, "--timeout-ms");
  }

  private buildSessionOptions(options: RunCommandOptions): RunCommandOptions {
    return {
      ...options,
      path: options.path?.trim() || process.cwd(),
      maxIterations: options.maxIterations ?? DEFAULT_MAX_ITERATIONS,
      model: options.model?.trim() || DEFAULT_MODEL,
      timeoutMs: options.timeoutMs ?? DEFAULT_TIMEOUT_MS,
      apply: options.apply ?? false,
      keepSandbox: options.keepSandbox ?? false,
      testCommand: options.testCommand?.trim() || undefined,
    };
  }

  private isInteractiveTerminal(): boolean {
    return Boolean(process.stdout.isTTY && process.stdin.isTTY);
  }

  private async runPlainSession(sessionOptions: RunCommandOptions, initialGoal: string): Promise<void> {
    const rl = createInterface({ input, output });

    console.log("[tdai] Interactive session started.");
    console.log("[tdai] TTY unavailable; using plain fallback mode.");
    this.printSessionConfig(sessionOptions);
    console.log('[tdai] Enter a goal and press Enter. Type "quit" to exit.');

    try {
      let nextGoal = initialGoal || (await this.askForGoal(rl));

      while (nextGoal) {
        if (this.isExitCommand(nextGoal)) {
          break;
        }

        const startedAt = Date.now();

        try {
          const result = await this.orchestrator.execute(
            buildRunRequest(nextGoal, sessionOptions),
            printProgressEvent,
          );
          printRunResult(result, Date.now() - startedAt);

          if (!result.passed || !result.review.approved) {
            process.exitCode = 1;
          }
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          console.error(`[tdai] ${message}`);
          process.exitCode = 1;
        }

        const again = await rl.question("\n[tdai] Run another goal? (y/N): ");
        if (!this.isYes(again)) {
          break;
        }

        nextGoal = await this.askForGoal(rl);
      }
    } finally {
      rl.close();
    }

    console.log("[tdai] Session ended.");
  }

  private async askForGoal(rl: ReturnType<typeof createInterface>): Promise<string> {
    return (await rl.question("\n[tdai] Goal: ")).trim();
  }

  private isExitCommand(value: string): boolean {
    const normalized = value.trim().toLowerCase();
    return normalized === "quit" || normalized === "exit" || normalized === ":q";
  }

  private isYes(value: string): boolean {
    const normalized = value.trim().toLowerCase();
    return normalized === "y" || normalized === "yes";
  }

  private printSessionConfig(options: RunCommandOptions): void {
    console.log(`[tdai] path=${options.path}`);
    console.log(`[tdai] model=${options.model}`);
    console.log(`[tdai] apply=${options.apply ? "on" : "off"}`);
    console.log(`[tdai] maxIterations=${options.maxIterations}`);
    console.log(`[tdai] timeoutMs=${options.timeoutMs}`);
    if (options.testCommand) {
      console.log(`[tdai] testCommand=${options.testCommand}`);
    }
  }
}
