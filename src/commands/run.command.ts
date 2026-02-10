import { Injectable } from "@nestjs/common";
import { Command, CommandRunner, Option } from "nest-commander";

import type { RunCommandOptions } from "../types/run-options.js";
import { TdaiOrchestratorService } from "../services/tdai-orchestrator.service.js";
import {
  buildRunRequest,
  DEFAULT_MODEL,
  parsePositiveInt,
  printProgressEvent,
  printRunResult,
} from "./run-shared.js";

@Command({
  name: "run",
  arguments: "[goal...]",
  description: "Run the 3-stage TDAI workflow for a coding goal.",
})
@Injectable()
export class RunCommand extends CommandRunner {
  public constructor(private readonly orchestrator: TdaiOrchestratorService) {
    super();
  }

  public override async run(passedParams: string[], options: RunCommandOptions): Promise<void> {
    const goal = options.goal?.trim() || passedParams.join(" ").trim();
    if (!goal) {
      throw new Error("Goal is required. Use `tdai run --goal \"...\"`.");
    }

    const startedAt = Date.now();
    const result = await this.orchestrator.execute(buildRunRequest(goal, options), printProgressEvent);
    const totalMs = Date.now() - startedAt;
    printRunResult(result, totalMs);

    if (!result.passed || !result.review.approved) {
      process.exitCode = 1;
    }
  }

  @Option({
    flags: "-g, --goal [goal]",
    description: "Goal to achieve.",
  })
  private parseGoal(value: string): string {
    return value;
  }

  @Option({
    flags: "-p, --path [path]",
    description: "Target project path. Defaults to current directory.",
  })
  private parsePath(value: string): string {
    return value;
  }

  @Option({
    flags: "-t, --test-command [command]",
    description: "Optional explicit test command.",
  })
  private parseTestCommand(value: string): string {
    return value;
  }

  @Option({
    flags: "-i, --max-iterations [number]",
    description: "Max implementation iterations before failing.",
  })
  private parseMaxIterations(value: string): number {
    return parsePositiveInt(value, "--max-iterations");
  }

  @Option({
    flags: "--apply",
    description: "Apply sandbox changes back to the source project when successful.",
  })
  private parseApply(): boolean {
    return true;
  }

  @Option({
    flags: "--keep-sandbox",
    description: "Keep sandbox folder after execution.",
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
}
