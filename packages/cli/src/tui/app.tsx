import { Box, Text, useInput } from "ink";
import { useState } from "react";

export function App() {
  const [input, setInput] = useState("");
  const [messages, setMessages] = useState<string[]>([]);

  useInput((character, key) => {
    if (key.return) {
      if (!input) {
        return;
      }

      setMessages((currentMessages) => [...currentMessages, input]);
      setInput("");
      return;
    }

    if (key.backspace || key.delete) {
      setInput((currentInput) => currentInput.slice(0, -1));
      return;
    }

    if (character && !key.ctrl && !key.meta) {
      setInput((currentInput) => currentInput + character);
    }
  });

  return (
    <Box flexDirection="column">
      <Text>daijob</Text>
      <Text> </Text>

      {messages.map((message, index) => (
        <Box key={`${index}:${message}`} flexDirection="column">
          <Text>› {message}</Text>
          <Text> </Text>
          <Text>echo: {message}</Text>
          <Text> </Text>
        </Box>
      ))}

      <Text>› {input}_</Text>
    </Box>
  );
}
