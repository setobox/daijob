import { Box, Text, useApp, useInput } from "ink";
import { useEffect, useState } from "react";

export function App() {
  const [input, setInput] = useState("");
  const [submittedInput, setSubmittedInput] = useState<string>();
  const { exit, waitUntilRenderFlush } = useApp();

  useInput(
    (character, key) => {
      if (key.return) {
        setSubmittedInput(input);
        return;
      }

      if (key.backspace || key.delete) {
        setInput((currentInput) => currentInput.slice(0, -1));
        return;
      }

      if (character && !key.ctrl && !key.meta) {
        setInput((currentInput) => currentInput + character);
      }
    },
    { isActive: submittedInput === undefined },
  );

  useEffect(() => {
    if (submittedInput === undefined) {
      return;
    }

    void waitUntilRenderFlush().then(() => exit());
  }, [exit, submittedInput, waitUntilRenderFlush]);

  return (
    <Box flexDirection="column">
      <Text>daijob</Text>
      <Text> </Text>
      <Text>
        › {input}
        {submittedInput === undefined ? "_" : ""}
      </Text>
      {submittedInput === undefined ? null : (
        <>
          <Text> </Text>
          <Text>You: {submittedInput}</Text>
        </>
      )}
    </Box>
  );
}
