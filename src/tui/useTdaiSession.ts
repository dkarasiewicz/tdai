import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { buildRunRequest } from "../commands/run-shared.js";
import type { TdaiOrchestratorService } from "../services/tdai-orchestrator.service.js";
import type { ProgressStage, RunProgressEvent } from "../types/run-options.js";
import type { TdaiSessionActions, TdaiSessionConfig, TdaiSessionState } from "./types.js";

const STAGE_ORDER: ProgressStage[] = ["setup", "stage1", "stage2", "stage3", "apply", "cleanup"];
const YES_VALUES = new Set(["y", "yes"]);

function createInitialStages() {
  return STAGE_ORDER.map((stage) => ({
    stage,
    status: "idle" as const,
    message: "",
    updatedAt: undefined,
  }));
}

function isExitCommand(value: string): boolean {
  const normalized = value.trim().toLowerCase();
  return normalized === "quit" || normalized === "exit" || normalized === ":q";
}

export function useTdaiSession(
  orchestrator: TdaiOrchestratorService,
  config: TdaiSessionConfig,
): { state: TdaiSessionState; actions: TdaiSessionActions } {
  const [state, setState] = useState<TdaiSessionState>({
    mode: "goal_input",
    goalInput: config.initialGoal,
    continueInput: "n",
    currentGoal: undefined,
    runId: undefined,
    activeStage: undefined,
    activeStageElapsedMs: 0,
    latestAction: undefined,
    latestActionStage: undefined,
    latestActionAt: undefined,
    latestHeartbeat: undefined,
    events: [],
    stages: createInitialStages(),
    outcome: undefined,
    exitCode: 0,
    quitRequested: false,
  });

  const abortControllerRef = useRef<AbortController | undefined>(undefined);
  const initialRunStarted = useRef(false);

  const handleProgress = useCallback((event: RunProgressEvent) => {
    setState((previous) => {
      const stageChanged = previous.activeStage !== event.stage;
      const compactMessage = event.message.replace(/\s+/g, " ").trim();
      const stages = previous.stages.map((entry) =>
        entry.stage === event.stage
          ? {
              ...entry,
              status: event.status,
              message:
                event.heartbeat && entry.message.length > 0 && event.status !== "completed" && event.status !== "error"
                  ? entry.message
                  : compactMessage,
              updatedAt: event.timestamp,
            }
          : entry,
      );

      const nextElapsed =
        typeof event.activeStageElapsedMs === "number"
          ? event.activeStageElapsedMs
          : typeof event.elapsedMs === "number"
            ? event.elapsedMs
            : stageChanged || event.status === "started" || event.status === "completed" || event.status === "error"
              ? 0
              : previous.activeStageElapsedMs;

      return {
        ...previous,
        runId: event.runId,
        activeStage: event.stage,
        activeStageElapsedMs: nextElapsed,
        latestAction: event.heartbeat ? previous.latestAction : compactMessage,
        latestActionStage: event.heartbeat ? previous.latestActionStage : event.stage,
        latestActionAt: event.heartbeat ? previous.latestActionAt : event.timestamp,
        latestHeartbeat: event.heartbeat ? compactMessage : previous.latestHeartbeat,
        events: [...previous.events.slice(-199), event],
        stages,
      };
    });
  }, []);

  const executeGoal = useCallback(
    async (goal: string) => {
      const normalizedGoal = goal.trim();
      if (!normalizedGoal) {
        return;
      }

      const abortController = new AbortController();
      abortControllerRef.current = abortController;
      const startedAt = Date.now();

      setState((previous) => ({
        ...previous,
        mode: "running",
        currentGoal: normalizedGoal,
        goalInput: normalizedGoal,
        activeStage: undefined,
        activeStageElapsedMs: 0,
        latestAction: undefined,
        latestActionStage: undefined,
        latestActionAt: undefined,
        latestHeartbeat: undefined,
        stages: createInitialStages(),
        outcome: undefined,
      }));

      try {
        const request = {
          ...buildRunRequest(normalizedGoal, config.options),
          abortSignal: abortController.signal,
        };
        const result = await orchestrator.execute(request, handleProgress);

        setState((previous) => ({
          ...previous,
          mode: "continue_prompt",
          continueInput: "n",
          outcome: {
            goal: normalizedGoal,
            durationMs: Date.now() - startedAt,
            result,
          },
          exitCode: !result.passed || !result.review.approved ? 1 : previous.exitCode,
        }));
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);

        setState((previous) => ({
          ...previous,
          mode: "continue_prompt",
          continueInput: "n",
          outcome: {
            goal: normalizedGoal,
            durationMs: Date.now() - startedAt,
            error: message,
          },
          exitCode: 1,
        }));
      } finally {
        abortControllerRef.current = undefined;
      }
    },
    [config.options, handleProgress, orchestrator],
  );

  const setGoalInput = useCallback((value: string) => {
    setState((previous) => ({ ...previous, goalInput: value }));
  }, []);

  const submitGoalInput = useCallback(async (submittedValue?: string) => {
    const goal = (submittedValue ?? state.goalInput).trim();
    if (!goal) {
      return;
    }

    if (isExitCommand(goal)) {
      setState((previous) => ({ ...previous, quitRequested: true }));
      return;
    }

    await executeGoal(goal);
  }, [executeGoal, state.goalInput]);

  const setContinueInput = useCallback((value: string) => {
    setState((previous) => ({ ...previous, continueInput: value }));
  }, []);

  const submitContinueInput = useCallback((submittedValue?: string) => {
    const normalized = (submittedValue ?? state.continueInput).trim().toLowerCase();
    if (YES_VALUES.has(normalized)) {
      setState((previous) => ({
        ...previous,
        mode: "goal_input",
        goalInput: "",
        continueInput: "n",
        outcome: previous.outcome,
      }));
      return;
    }

    setState((previous) => ({ ...previous, quitRequested: true }));
  }, [state.continueInput]);

  const requestAbort = useCallback(() => {
    abortControllerRef.current?.abort();
  }, []);

  const requestQuit = useCallback(() => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }
    setState((previous) => ({ ...previous, quitRequested: true }));
  }, []);

  useEffect(() => {
    if (initialRunStarted.current) {
      return;
    }

    const initialGoal = config.initialGoal.trim();
    if (!initialGoal) {
      initialRunStarted.current = true;
      return;
    }

    initialRunStarted.current = true;
    void executeGoal(initialGoal);
  }, [config.initialGoal, executeGoal]);

  const actions = useMemo<TdaiSessionActions>(
    () => ({
      setGoalInput,
      submitGoalInput,
      setContinueInput,
      submitContinueInput,
      requestAbort,
      requestQuit,
    }),
    [requestAbort, requestQuit, setContinueInput, setGoalInput, submitContinueInput, submitGoalInput],
  );

  return { state, actions };
}
