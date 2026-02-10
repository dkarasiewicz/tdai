import { Box, Text } from "ink";

import type { RunProgressEvent } from "../../types/run-options.js";

interface EventLogProps {
  events: RunProgressEvent[];
  limit?: number;
}

export function EventLog({ events, limit = 12 }: EventLogProps) {
  const latestHeartbeatIndex = findLatestHeartbeatIndex(events);
  const filtered = events.filter((event, index) => !event.heartbeat || index === latestHeartbeatIndex);
  const lines = filtered.slice(-limit);

  return (
    <Box flexDirection="column" marginTop={1}>
      <Text bold>Event Log</Text>
      {lines.length === 0 ? <Text color="gray">No events yet.</Text> : null}
      {lines.map((event, index) => (
        <Text key={`${event.timestamp}-${index}`} color={event.status === "error" ? "red" : "gray"}>
          [{event.timestamp.slice(11, 19)}] {event.stage}
          {typeof event.iteration === "number" && typeof event.maxIterations === "number"
            ? ` ${event.iteration}/${event.maxIterations}`
            : ""}
          : {compact(event.message)}
          {event.heartbeat ? " (hb)" : ""}
        </Text>
      ))}
    </Box>
  );
}

function compact(value: string): string {
  const normalized = value.replace(/\s+/g, " ").trim();
  if (normalized.length <= 120) {
    return normalized;
  }

  return `${normalized.slice(0, 117)}...`;
}

function findLatestHeartbeatIndex(events: RunProgressEvent[]): number {
  for (let index = events.length - 1; index >= 0; index -= 1) {
    if (events[index]?.heartbeat) {
      return index;
    }
  }

  return -1;
}
