import { useEffect, useMemo, useState } from "react";
import { Box, render, Text, useApp, useInput } from "ink";
import TextInput from "ink-text-input";

import type { TdaiOrchestratorService } from "../services/tdai-orchestrator.service.js";
import type { RunCommandOptions } from "../types/run-options.js";
import { EventLog } from "./components/EventLog.js";
import { HelpBar } from "./components/HelpBar.js";
import { StagePanel } from "./components/StagePanel.js";
import { useTdaiSession } from "./useTdaiSession.js";

interface TdaiAppProps {
  orchestrator: TdaiOrchestratorService;
  sessionOptions: RunCommandOptions;
  initialGoal: string;
  onDone: (exitCode: number) => void;
}

const SPINNER_FRAMES = ["-", "\\", "|", "/"];

function TdaiApp({ orchestrator, sessionOptions, initialGoal, onDone }: TdaiAppProps) {
  const { exit } = useApp();
  const { state, actions } = useTdaiSession(orchestrator, {
    options: sessionOptions,
    initialGoal,
  });

  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    const timer = setInterval(() => {
      setNow(Date.now());
    }, 250);

    return () => {
      clearInterval(timer);
    };
  }, []);

  useEffect(() => {
    if (state.quitRequested && state.mode !== "running") {
      onDone(state.exitCode);
      exit();
    }
  }, [exit, onDone, state.exitCode, state.mode, state.quitRequested]);

  useInput((input) => {
    if (state.mode === "running") {
      if (input === "x") {
        actions.requestAbort();
      }

      if (input === "q") {
        actions.requestQuit();
      }
    }
  });

  const spinner = useMemo(() => {
    const index = Math.floor(now / 250) % SPINNER_FRAMES.length;
    return SPINNER_FRAMES[index] ?? "-";
  }, [now]);

  const activityIndicator = state.mode === "running" ? spinner : "•";

  const activeStageDurationLabel = state.activeStageElapsedMs > 0
    ? `${Math.max(1, Math.round(state.activeStageElapsedMs / 1000))}s`
    : "0s";

  return (
    <Box flexDirection="column">
      <Text bold color="cyan">TDAI Session</Text>
      <Text>path={sessionOptions.path}</Text>
      <Text>model={sessionOptions.model} apply={sessionOptions.apply ? "on" : "off"} maxIterations={sessionOptions.maxIterations}</Text>

      <Box marginTop={1} flexDirection="column">
        <Text bold>Run</Text>
        <Text>goal={(state.currentGoal ?? state.goalInput) || "(waiting for input)"}</Text>
        <Text>runId={state.runId ?? "(not started)"}</Text>
        <Text>
          {activityIndicator} stage={state.activeStage ?? "idle"} elapsed={activeStageDurationLabel}
        </Text>
        <Text>
          action=
          {state.latestAction
            ? `${state.latestActionStage ?? "idle"}: ${compact(state.latestAction, 110)}`
            : "(waiting for first action event)"}
        </Text>
        {state.mode === "running" && state.latestHeartbeat ? (
          <Text color="gray">heartbeat={compact(state.latestHeartbeat, 110)}</Text>
        ) : null}
      </Box>

      <StagePanel stages={state.stages} activeStage={state.activeStage} />

      {state.outcome ? (
        <Box marginTop={1} flexDirection="column">
          <Text bold>Last Result</Text>
          {state.outcome.result ? (
            <>
              <Text>goal={state.outcome.goal}</Text>
              <Text>tests={state.outcome.result.passed ? "GREEN" : "RED"} review={state.outcome.result.review.approved ? "approved" : "rejected"}</Text>
              <Text>attempts={state.outcome.result.attempts.length} total={Math.round(state.outcome.durationMs / 1000)}s</Text>
            </>
          ) : (
            <Text color="red">error={state.outcome.error}</Text>
          )}
        </Box>
      ) : null}

      <Box marginTop={1} flexDirection="column">
        {state.mode === "goal_input" ? (
          <>
            <Text>Enter goal and press Enter (type quit to exit):</Text>
            <TextInput value={state.goalInput} onChange={actions.setGoalInput} onSubmit={(value) => {
              void actions.submitGoalInput(value);
            }} />
          </>
        ) : null}

        {state.mode === "running" ? (
          <Text color="yellow">Run in progress. Press x to abort this run or q to abort and quit session.</Text>
        ) : null}

        {state.mode === "continue_prompt" ? (
          <>
            <Text>Run another goal? (yes/N)</Text>
            <TextInput value={state.continueInput} onChange={actions.setContinueInput} onSubmit={(value) => {
              actions.submitContinueInput(value);
            }} />
          </>
        ) : null}
      </Box>

      <EventLog events={state.events} limit={10} />
      <HelpBar mode={state.mode} />
    </Box>
  );
}

function compact(value: string, maxLength: number): string {
  const normalized = value.replace(/\s+/g, " ").trim();
  if (normalized.length <= maxLength) {
    return normalized;
  }

  return `${normalized.slice(0, maxLength - 3)}...`;
}

interface RunInkSessionOptions {
  orchestrator: TdaiOrchestratorService;
  sessionOptions: RunCommandOptions;
  initialGoal: string;
}

export async function runInkSession(options: RunInkSessionOptions): Promise<number> {
  let resolved = false;

  return new Promise<number>((resolve) => {
    const finalize = (code: number): void => {
      if (resolved) {
        return;
      }

      resolved = true;
      resolve(code);
    };

    const instance = render(
      <TdaiApp
        orchestrator={options.orchestrator}
        sessionOptions={options.sessionOptions}
        initialGoal={options.initialGoal}
        onDone={finalize}
      />,
    );

    void instance.waitUntilExit().then(() => {
      finalize(0);
    });
  });
}
