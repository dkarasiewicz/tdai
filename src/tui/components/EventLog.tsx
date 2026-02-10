import { Box, Text } from "ink";

import { formatProgressLine } from "../../commands/run-shared.js";
import type { RunProgressEvent } from "../../types/run-options.js";

interface EventLogProps {
  events: RunProgressEvent[];
  limit?: number;
}

export function EventLog({ events, limit = 12 }: EventLogProps) {
  const lines = events.slice(-limit);

  return (
    <Box flexDirection="column" marginTop={1}>
      <Text bold>Event Log</Text>
      {lines.length === 0 ? <Text color="gray">No events yet.</Text> : null}
      {lines.map((event, index) => (
        <Text key={`${event.timestamp}-${index}`} color={event.status === "error" ? "red" : "gray"}>
          {formatProgressLine(event)}
        </Text>
      ))}
    </Box>
  );
}
