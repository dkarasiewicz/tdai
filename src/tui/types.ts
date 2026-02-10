import type {
  ProgressStage,
  ProgressStatus,
  RunCommandOptions,
  RunProgressEvent,
  RunResult,
} from "../types/run-options.js";

export interface TdaiSessionConfig {
  options: RunCommandOptions;
  initialGoal: string;
}

export type StageViewStatus = ProgressStatus | "idle";

export interface StageViewState {
  stage: ProgressStage;
  status: StageViewStatus;
  message: string;
  updatedAt?: string;
}

export interface RunOutcome {
  goal: string;
  durationMs: number;
  result?: RunResult;
  error?: string;
}

export interface TdaiSessionState {
  mode: "goal_input" | "running" | "continue_prompt";
  goalInput: string;
  continueInput: string;
  currentGoal?: string;
  runId?: string;
  activeStage?: ProgressStage;
  activeStageElapsedMs: number;
  latestAction?: string;
  latestActionStage?: ProgressStage;
  latestActionAt?: string;
  latestHeartbeat?: string;
  events: RunProgressEvent[];
  stages: StageViewState[];
  outcome?: RunOutcome;
  exitCode: number;
  quitRequested: boolean;
}

export interface TdaiSessionActions {
  setGoalInput: (value: string) => void;
  submitGoalInput: (submittedValue?: string) => Promise<void>;
  setContinueInput: (value: string) => void;
  submitContinueInput: (submittedValue?: string) => void;
  requestAbort: () => void;
  requestQuit: () => void;
}
