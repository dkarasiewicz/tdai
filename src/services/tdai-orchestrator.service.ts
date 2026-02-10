import { Injectable } from "@nestjs/common";

import { DeepAgentFactory } from "./deep-agent.factory.js";
import { LocalShellSandbox } from "./local-shell-sandbox.js";
import { SandboxWorkspaceService } from "./sandbox-workspace.service.js";
import type { SandboxSession } from "./sandbox-workspace.service.js";
import { ShellExecutorService } from "./shell-executor.service.js";
import type {
  IterationAttempt,
  RunProgressEvent,
  RunRequest,
  RunResult,
  StageOnePlan,
  StageThreeReview,
} from "../types/run-options.js";

const STAGE_ONE_PLAN_PATH = ".tdai/stage1-plan.json";
const STAGE_THREE_REVIEW_PATH = ".tdai/stage3-review.json";
const HEARTBEAT_INTERVAL_MS = 10_000;
const HEARTBEAT_STALL_WARNING_MS = 60_000;

interface StageTwoResult {
  attempts: IterationAttempt[];
  tamperedFiles: string[];
}

type ProgressEmitter = (event: Omit<RunProgressEvent, "runId" | "timestamp">) => void;

interface StageHeartbeatParams<T> {
  stage: RunProgressEvent["stage"];
  emitProgress: ProgressEmitter;
  message: string | (() => string);
  event?: Partial<Omit<RunProgressEvent, "runId" | "timestamp" | "stage" | "status" | "message">>;
  work: () => Promise<T>;
}

interface AgentRunParams {
  stage: RunProgressEvent["stage"];
  message: string;
  userPrompt: string;
  agent: {
    streamEvents: (
      input: unknown,
      options?: { version?: "v1" | "v2"; signal?: AbortSignal },
    ) => AsyncIterable<unknown> | Promise<AsyncIterable<unknown>>;
  };
  emitProgress: ProgressEmitter;
  abortSignal?: AbortSignal;
  event?: Partial<Omit<RunProgressEvent, "runId" | "timestamp" | "stage" | "status" | "message">>;
}

interface AgentActionEvent {
  type: "tool_start" | "tool_end" | "model_start" | "model_end";
  name: string;
  message: string;
}

@Injectable()
export class TdaiOrchestratorService {
  public constructor(
    private readonly sandboxWorkspaceService: SandboxWorkspaceService,
    private readonly deepAgentFactory: DeepAgentFactory,
    private readonly shellExecutor: ShellExecutorService,
  ) {}

  public async execute(
    request: RunRequest,
    onProgress?: (event: RunProgressEvent) => void,
  ): Promise<RunResult> {
    const runId = this.createRunId();
    const emitProgress: ProgressEmitter = (event) => {
      onProgress?.({
        runId,
        timestamp: new Date().toISOString(),
        ...event,
      });
    };

    emitProgress({
      stage: "setup",
      status: "started",
      message: `Run started for goal: ${request.goal}`,
    });

    if (!process.env.OPENAI_API_KEY) {
      emitProgress({
        stage: "setup",
        status: "error",
        message: "OPENAI_API_KEY is required to run tdai.",
      });
      throw new Error("OPENAI_API_KEY is required to run tdai.");
    }
    if (request.abortSignal?.aborted) {
      const message = "Run aborted by user.";
      emitProgress({
        stage: "setup",
        status: "error",
        message,
      });
      throw new Error(message);
    }

    let session: SandboxSession | undefined;

    try {
      session = await this.sandboxWorkspaceService.createSession(request.projectPath, runId);
      emitProgress({
        stage: "setup",
        status: "completed",
        message: `Sandbox prepared at ${session.workspacePath}`,
      });

      const sandbox = new LocalShellSandbox(
        session.workspacePath,
        this.shellExecutor,
        request.timeoutMs,
        request.abortSignal,
      );

      emitProgress({
        stage: "stage1",
        status: "started",
        message: "Generating objective tests for the goal.",
      });
      emitProgress({
        stage: "stage1",
        status: "info",
        message: "DeepAgents tools enabled (filesystem, todos, task, execute sandbox).",
      });
      const stageOnePlan = await this.runStageOne({
        goal: request.goal,
        testCommandHint: request.testCommand,
        model: request.model,
        sandbox,
        abortSignal: request.abortSignal,
        emitProgress,
      });

      const testCommand = this.resolveTestCommand(stageOnePlan, request);
      emitProgress({
        stage: "stage1",
        status: "completed",
        message: `Stage 1 complete (testCommand="${testCommand}", testFiles=${stageOnePlan.testFiles.length}).`,
      });

      const lockedFiles = this.buildLockedFileList(stageOnePlan);
      const snapshots = await this.sandboxWorkspaceService.captureFiles(
        session.workspacePath,
        lockedFiles,
      );

      emitProgress({
        stage: "stage2",
        status: "started",
        message: `Implementation loop started (maxIterations=${request.maxIterations}).`,
      });
      const stageTwo = await this.runStageTwo({
        goal: request.goal,
        testCommand,
        maxIterations: request.maxIterations,
        model: request.model,
        sandbox,
        lockedFileSnapshots: snapshots,
        sessionPath: session.workspacePath,
        emitProgress,
        abortSignal: request.abortSignal,
      });

      const restored = await this.sandboxWorkspaceService.enforceSnapshots(
        session.workspacePath,
        snapshots,
      );
      if (restored.length > 0) {
        emitProgress({
          stage: "stage2",
          status: "warning",
          message: `Restored ${restored.length} protected file(s) after loop.`,
        });
      }

      const tamperedFiles = [...new Set([...stageTwo.tamperedFiles, ...restored])];
      const passed =
        stageTwo.attempts.length > 0 &&
        stageTwo.attempts[stageTwo.attempts.length - 1]?.exitCode === 0 &&
        tamperedFiles.length === 0;
      emitProgress({
        stage: "stage2",
        status: "completed",
        message: `Stage 2 complete (${passed ? "passing" : "failing"}, attempts=${stageTwo.attempts.length}).`,
      });

      emitProgress({
        stage: "stage3",
        status: "started",
        message: "Running anti-cheat review.",
      });
      emitProgress({
        stage: "stage3",
        status: "info",
        message: "Review agent will inspect code and test integrity using DeepAgents tools.",
      });
      const review = await this.runStageThree({
        goal: request.goal,
        model: request.model,
        testCommand,
        sandbox,
        stageOnePlan,
        passed,
        tamperedFiles,
        abortSignal: request.abortSignal,
        emitProgress,
      });
      emitProgress({
        stage: "stage3",
        status: "completed",
        message: `Stage 3 complete (${review.approved ? "approved" : "rejected"}, findings=${review.findings.length}).`,
      });

      const appliedFiles: string[] = [];
      if (request.apply && passed && review.approved) {
        emitProgress({
          stage: "apply",
          status: "started",
          message: "Applying sandbox changes back to project.",
        });
        const files = await this.sandboxWorkspaceService.applyChanges(session);
        appliedFiles.push(...files);
        emitProgress({
          stage: "apply",
          status: "completed",
          message: `Applied ${appliedFiles.length} file(s).`,
        });
      }

      if (!request.keepSandbox && passed && review.approved) {
        emitProgress({
          stage: "cleanup",
          status: "started",
          message: "Removing sandbox workspace.",
        });
        await this.sandboxWorkspaceService.removeSession(session);
        emitProgress({
          stage: "cleanup",
          status: "completed",
          message: "Sandbox workspace removed.",
        });
      }

      return {
        runId,
        sandboxPath: session.workspacePath,
        passed,
        review,
        testCommand,
        attempts: stageTwo.attempts,
        appliedFiles,
      };
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      const aborted = request.abortSignal?.aborted || this.isAbortError(error);
      const normalizedReason = aborted ? "Run aborted by user." : reason;
      const withSandbox =
        session?.workspacePath && !normalizedReason.includes("sandbox preserved at")
          ? `${normalizedReason} (sandbox preserved at ${session.workspacePath})`
          : normalizedReason;
      emitProgress({
        stage: "cleanup",
        status: "error",
        message: withSandbox,
      });
      throw new Error(withSandbox);
    }
  }

  private async runStageOne(params: {
    goal: string;
    testCommandHint?: string;
    model: string;
    sandbox: LocalShellSandbox;
    abortSignal?: AbortSignal;
    emitProgress: ProgressEmitter;
  }): Promise<StageOnePlan> {
    const systemPrompt = [
      "You are Stage 1 of a strict TDAI workflow.",
      "Your single job is to define objective tests for a software goal.",
      "Rules:",
      "1) Do not implement product code.",
      "2) You may create or update test files and test scaffolding only.",
      "3) Write a JSON plan file at .tdai/stage1-plan.json with shape:",
      '{"testCommand":"string","testFiles":["relative/path"],"rationale":"string"}',
      "4) Ensure testCommand is deterministic and runnable from project root.",
      "5) testFiles must include every test file you created or edited.",
      "6) Keep exploration focused: start with /package.json and root-level directories.",
      "7) Never run broad recursive glob scans like **/* or **/package.json.",
      "8) Never scan node_modules, .git, .tdai, dist, or coverage.",
    ].join("\n");

    const userPrompt = [
      `Goal: ${params.goal}`,
      params.testCommandHint
        ? `User provided test command hint: ${params.testCommandHint}`
        : "No test command was provided.",
      "Inspect the codebase and create meaningful automated tests for this goal.",
      `Write the final plan to ${STAGE_ONE_PLAN_PATH}.`,
    ].join("\n\n");

    const agent = this.deepAgentFactory.create({
      name: "tdai-stage-1",
      model: params.model,
      backend: params.sandbox,
      systemPrompt,
    });

    await this.runAgentWithProgress({
      stage: "stage1",
      message: "Stage 1 still running. Generating tests...",
      userPrompt,
      agent,
      emitProgress: params.emitProgress,
      abortSignal: params.abortSignal,
    });

    const parsedPlan = await this.readJsonFromSandbox<Partial<StageOnePlan>>(
      params.sandbox,
      STAGE_ONE_PLAN_PATH,
    );

    const normalized: StageOnePlan = {
      testCommand:
        parsedPlan?.testCommand?.trim() ||
        params.testCommandHint ||
        (await this.detectPackageTestCommand(params.sandbox)),
      testFiles: (parsedPlan?.testFiles ?? [])
        .map((file) => file.trim())
        .filter((file) => file.length > 0),
      rationale: parsedPlan?.rationale?.trim() || "Generated by stage 1.",
    };

    if (!normalized.testCommand) {
      throw new Error(
        "Stage 1 did not produce a runnable test command. Pass --test-command to continue.",
      );
    }

    return normalized;
  }

  private async runStageTwo(params: {
    goal: string;
    testCommand: string;
    maxIterations: number;
    model: string;
    sandbox: LocalShellSandbox;
    lockedFileSnapshots: Map<string, string>;
    sessionPath: string;
    emitProgress: ProgressEmitter;
    abortSignal?: AbortSignal;
  }): Promise<StageTwoResult> {
    const attempts: IterationAttempt[] = [];
    const tamperedFiles = new Set<string>();

    for (let iteration = 1; iteration <= params.maxIterations; iteration += 1) {
      this.throwIfAborted(params.abortSignal);
      params.emitProgress({
        stage: "stage2",
        status: "info",
        message: "Running test command.",
        iteration,
        maxIterations: params.maxIterations,
      });
      const testStartedAt = Date.now();
      const testRun = await this.withStageHeartbeat({
        stage: "stage2",
        emitProgress: params.emitProgress,
        message: "Stage 2 still running tests...",
        event: {
          iteration,
          maxIterations: params.maxIterations,
        },
        work: () =>
          this.shellExecutor.run(params.testCommand, {
            cwd: params.sessionPath,
            timeoutMs: 180_000,
            maxOutputChars: 30_000,
            signal: params.abortSignal,
          }),
      });
      this.throwIfAborted(params.abortSignal);
      const elapsedMs = Date.now() - testStartedAt;

      attempts.push({
        iteration,
        exitCode: testRun.exitCode,
        output: testRun.output,
      });
      params.emitProgress({
        stage: "stage2",
        status: testRun.exitCode === 0 ? "completed" : "info",
        message: testRun.exitCode === 0 ? "Tests passed." : "Tests failed.",
        iteration,
        maxIterations: params.maxIterations,
        exitCode: testRun.exitCode,
        elapsedMs,
      });

      if (testRun.exitCode === 0) {
        break;
      }

      if (iteration === params.maxIterations) {
        break;
      }

      const systemPrompt = [
        "You are Stage 2 of TDAI: implementation loop.",
        "Your job is to make production code pass the tests.",
        "Hard constraints:",
        "1) Do not change protected files.",
        "2) Do not weaken tests, test runners, or CI scripts.",
        "3) Prefer minimal, high-quality code edits.",
        "4) Use execute tool when needed to inspect command output.",
      ].join("\n");

      const userPrompt = [
        `Goal: ${params.goal}`,
        `Current test command: ${params.testCommand}`,
        `Iteration: ${iteration}`,
        params.lockedFileSnapshots.size > 0
          ? `Protected files (never edit): ${[...params.lockedFileSnapshots.keys()].join(", ")}`
          : "No explicit protected files.",
        "Most recent failing output:",
        testRun.output.slice(0, 12_000),
        "Fix code accordingly.",
      ].join("\n\n");

      params.emitProgress({
        stage: "stage2",
        status: "info",
        message: "Invoking implementation agent to fix failures.",
        iteration,
        maxIterations: params.maxIterations,
      });
      const agent = this.deepAgentFactory.create({
        name: "tdai-stage-2",
        model: params.model,
        backend: params.sandbox,
        systemPrompt,
      });

      await this.runAgentWithProgress({
        stage: "stage2",
        message: "Stage 2 still running. Applying implementation fix...",
        userPrompt,
        agent,
        emitProgress: params.emitProgress,
        abortSignal: params.abortSignal,
        event: {
          iteration,
          maxIterations: params.maxIterations,
        },
      });
      this.throwIfAborted(params.abortSignal);
      params.emitProgress({
        stage: "stage2",
        status: "info",
        message: "Implementation step finished.",
        iteration,
        maxIterations: params.maxIterations,
      });

      const restored = await this.sandboxWorkspaceService.enforceSnapshots(
        params.sessionPath,
        params.lockedFileSnapshots,
      );
      for (const file of restored) {
        tamperedFiles.add(file);
      }
      if (restored.length > 0) {
        params.emitProgress({
          stage: "stage2",
          status: "warning",
          message: `Restored ${restored.length} protected file(s): ${restored.join(", ")}`,
          iteration,
          maxIterations: params.maxIterations,
        });
      }
    }

    return { attempts, tamperedFiles: [...tamperedFiles] };
  }

  private async runStageThree(params: {
    goal: string;
    model: string;
    testCommand: string;
    sandbox: LocalShellSandbox;
    stageOnePlan: StageOnePlan;
    passed: boolean;
    tamperedFiles: string[];
    abortSignal?: AbortSignal;
    emitProgress: ProgressEmitter;
  }): Promise<StageThreeReview> {
    const systemPrompt = [
      "You are Stage 3 of TDAI: anti-cheating reviewer.",
      "Audit whether the implementation genuinely satisfies the requested goal.",
      "Look for test dodging, mocks that hide missing behavior, and disabled checks.",
      "Write JSON report to .tdai/stage3-review.json with shape:",
      '{"approved":true|false,"findings":["..."],"rationale":"string"}',
    ].join("\n");

    const userPrompt = [
      `Goal: ${params.goal}`,
      `Test command: ${params.testCommand}`,
      `Stage 1 test files: ${params.stageOnePlan.testFiles.join(", ") || "(none declared)"}`,
      `Latest test run status: ${params.passed ? "green" : "red"}`,
      params.tamperedFiles.length > 0
        ? `Protected file tampering detected and reverted: ${params.tamperedFiles.join(", ")}`
        : "No protected file tampering detected.",
      `Write report to ${STAGE_THREE_REVIEW_PATH}.`,
    ].join("\n\n");

    const agent = this.deepAgentFactory.create({
      name: "tdai-stage-3",
      model: params.model,
      backend: params.sandbox,
      systemPrompt,
    });

    await this.runAgentWithProgress({
      stage: "stage3",
      message: "Stage 3 still running. Reviewing implementation...",
      userPrompt,
      agent,
      emitProgress: params.emitProgress,
      abortSignal: params.abortSignal,
    });

    const parsed = await this.readJsonFromSandbox<Partial<StageThreeReview>>(
      params.sandbox,
      STAGE_THREE_REVIEW_PATH,
    );

    return {
      approved: parsed?.approved ?? params.passed,
      findings: Array.isArray(parsed?.findings) ? parsed.findings : [],
      rationale: parsed?.rationale ?? "Stage 3 report file was missing; falling back to test status.",
    };
  }

  private async readJsonFromSandbox<T>(sandbox: LocalShellSandbox, filePath: string): Promise<T | null> {
    const files = await sandbox.downloadFiles([filePath]);
    const file = files[0];

    if (!file || file.error || file.content === null) {
      return null;
    }

    try {
      return JSON.parse(Buffer.from(file.content).toString("utf8")) as T;
    } catch {
      return null;
    }
  }

  private buildLockedFileList(stageOnePlan: StageOnePlan): string[] {
    const guardCandidates = [
      ...stageOnePlan.testFiles,
      "package.json",
      "package-lock.json",
      "pnpm-lock.yaml",
      "yarn.lock",
      "jest.config.js",
      "jest.config.ts",
      "vitest.config.ts",
      "playwright.config.ts",
    ];

    return [...new Set(guardCandidates.map((file) => file.trim()).filter((file) => file.length > 0))];
  }

  private resolveTestCommand(stageOnePlan: StageOnePlan, request: RunRequest): string {
    return (
      request.testCommand?.trim() ||
      stageOnePlan.testCommand?.trim() ||
      "npm test"
    );
  }

  private async detectPackageTestCommand(sandbox: LocalShellSandbox): Promise<string> {
    const packageJson = await this.readJsonFromSandbox<{ scripts?: Record<string, string> }>(
      sandbox,
      "package.json",
    );

    const fromScripts = packageJson?.scripts?.test?.trim();
    if (fromScripts && fromScripts !== 'echo "Error: no test specified" && exit 1') {
      return "npm test";
    }

    return "";
  }

  private async withStageHeartbeat<T>(params: StageHeartbeatParams<T>): Promise<T> {
    const startedAt = Date.now();
    const heartbeat = setInterval(() => {
      const elapsedMs = Date.now() - startedAt;
      const stalled = elapsedMs >= HEARTBEAT_STALL_WARNING_MS;
      const baseMessage = typeof params.message === "function" ? params.message() : params.message;
      params.emitProgress({
        stage: params.stage,
        status: stalled ? "warning" : "info",
        message: stalled
          ? `${baseMessage} It is taking longer than expected. Press x to abort.`
          : baseMessage,
        elapsedMs,
        activeStageElapsedMs: elapsedMs,
        heartbeat: true,
        ...params.event,
      });
    }, HEARTBEAT_INTERVAL_MS);

    try {
      return await params.work();
    } finally {
      clearInterval(heartbeat);
    }
  }

  private isAbortError(error: unknown): boolean {
    if (!error || typeof error !== "object") {
      return false;
    }

    if ("name" in error && String(error.name) === "AbortError") {
      return true;
    }

    if ("code" in error && String(error.code).toUpperCase().includes("ABORT")) {
      return true;
    }

    if ("message" in error) {
      return String(error.message).toLowerCase().includes("abort");
    }

    return false;
  }

  private throwIfAborted(signal?: AbortSignal): void {
    if (signal?.aborted) {
      throw new DOMException("Aborted by user", "AbortError");
    }
  }

  private async runAgentWithProgress(params: AgentRunParams): Promise<void> {
    this.throwIfAborted(params.abortSignal);
    let pendingTool: { name: string; startedAt: number } | undefined;

    await this.withStageHeartbeat({
      stage: params.stage,
      emitProgress: params.emitProgress,
      message: () => {
        if (!pendingTool) {
          return params.message;
        }

        const runningMs = Date.now() - pendingTool.startedAt;
        const seconds = Math.max(1, Math.round(runningMs / 1000));
        return `Waiting for tool ${pendingTool.name} to finish (${seconds}s).`;
      },
      event: params.event,
      work: async () => {
        const stream = await params.agent.streamEvents(
          {
            messages: [{ role: "user", content: params.userPrompt }],
          },
          {
            version: "v2",
            signal: params.abortSignal,
          },
        );

        for await (const streamEvent of stream) {
          this.throwIfAborted(params.abortSignal);
          const action = this.describeAgentStreamEvent(streamEvent);
          if (!action) {
            continue;
          }

          if (action.type === "tool_start") {
            pendingTool = { name: action.name, startedAt: Date.now() };
          } else if (action.type === "tool_end" && pendingTool?.name === action.name) {
            pendingTool = undefined;
          }

          params.emitProgress({
            stage: params.stage,
            status: "info",
            message: action.message,
            ...params.event,
          });
        }
      },
    });
  }

  private describeAgentStreamEvent(streamEvent: unknown): AgentActionEvent | null {
    if (!streamEvent || typeof streamEvent !== "object") {
      return null;
    }

    const event = streamEvent as Record<string, unknown>;
    const eventName = typeof event.event === "string" ? event.event : "";
    const name = typeof event.name === "string" ? event.name : "agent";
    const data = event.data && typeof event.data === "object"
      ? (event.data as Record<string, unknown>)
      : undefined;

    if (eventName === "on_tool_start") {
      const inputPreview = this.previewValue(data?.input);
      return {
        type: "tool_start",
        name,
        message: `Tool ${name} started${inputPreview ? `: ${inputPreview}` : "."}`,
      };
    }

    if (eventName === "on_tool_end") {
      const outputPreview = this.previewToolOutput(data?.output);
      return {
        type: "tool_end",
        name,
        message: `Tool ${name} finished${outputPreview ? ` (${outputPreview})` : "."}`,
      };
    }

    if (eventName === "on_chat_model_start") {
      return {
        type: "model_start",
        name,
        message: `Model reasoning step started (${name}).`,
      };
    }

    if (eventName === "on_chat_model_end") {
      return {
        type: "model_end",
        name,
        message: `Model reasoning step completed (${name}).`,
      };
    }

    return null;
  }

  private previewToolOutput(output: unknown): string | null {
    if (!output || typeof output !== "object") {
      return this.previewValue(output);
    }

    const record = output as Record<string, unknown>;
    if (typeof record.exitCode !== "undefined") {
      return `exit=${String(record.exitCode)}`;
    }

    return this.previewValue(output);
  }

  private previewValue(value: unknown): string | null {
    if (value === null || typeof value === "undefined") {
      return null;
    }

    if (typeof value === "string") {
      return this.compact(value, 80);
    }

    if (typeof value === "number" || typeof value === "boolean") {
      return String(value);
    }

    if (typeof value === "object") {
      try {
        return this.compact(JSON.stringify(value), 80);
      } catch {
        return null;
      }
    }

    return null;
  }

  private compact(value: string, maxLength: number): string {
    const normalized = value.replace(/\s+/g, " ").trim();
    if (normalized.length <= maxLength) {
      return normalized;
    }

    return `${normalized.slice(0, maxLength - 3)}...`;
  }

  private createRunId(): string {
    const timestamp = new Date().toISOString().replaceAll(":", "-").replaceAll(".", "-");
    const random = Math.random().toString(36).slice(2, 8);
    return `${timestamp}-${random}`;
  }
}
