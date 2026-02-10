import { Box, Text } from "ink";

interface HelpBarProps {
  mode: "goal_input" | "running" | "continue_prompt";
}

export function HelpBar({ mode }: HelpBarProps) {
  return (
    <Box marginTop={1}>
      {mode === "running" ? (
        <Text color="yellow">Keys: x abort current run, q abort + quit session</Text>
      ) : (
        <Text color="yellow">Type a value and press Enter. In prompts: 'yes' to continue, anything else exits.</Text>
      )}
    </Box>
  );
}
