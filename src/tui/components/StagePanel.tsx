import { Box, Text } from "ink";
import type { ProgressStage } from "../../types/run-options.js";
import type { StageViewState } from "../types.js";

interface StagePanelProps {
  stages: StageViewState[];
  activeStage?: ProgressStage;
}

function symbolForStatus(status: StageViewState["status"]): string {
  if (status === "completed") {
    return "✓";
  }

  if (status === "warning") {
    return "!";
  }

  if (status === "error") {
    return "x";
  }

  if (status === "started" || status === "info") {
    return ">";
  }

  return ".";
}

function colorForStatus(status: StageViewState["status"]): string {
  if (status === "completed") {
    return "green";
  }

  if (status === "warning") {
    return "yellow";
  }

  if (status === "error") {
    return "red";
  }

  if (status === "started" || status === "info") {
    return "cyan";
  }

  return "gray";
}

export function StagePanel({ stages, activeStage }: StagePanelProps) {
  return (
    <Box flexDirection="column">
      <Text bold>Stages</Text>
      {stages.map((entry) => {
        const active = entry.stage === activeStage;
        const symbol = symbolForStatus(entry.status);

        return (
          <Text key={entry.stage} color={colorForStatus(entry.status)}>
            {active ? "*" : " "} [{symbol}] {entry.stage}
            {entry.message ? `: ${compact(entry.message)}` : ""}
          </Text>
        );
      })}
    </Box>
  );
}

function compact(value: string): string {
  const normalized = value.replace(/\s+/g, " ").trim();
  if (normalized.length <= 90) {
    return normalized;
  }

  return `${normalized.slice(0, 87)}...`;
}
