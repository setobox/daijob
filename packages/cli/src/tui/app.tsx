import type { Agent } from "@daijob/agent";
import { Box, Text, useInput } from "ink";
import { useRef, useState } from "react";

interface ConversationTurn {
  id: number;
  input: string;
  response: string;
  status: "running" | "completed" | "error";
  error?: string;
}

interface AppProps {
  agent: Agent;
}

function getErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function App({ agent }: AppProps) {
  const [input, setInput] = useState("");
  const [turns, setTurns] = useState<ConversationTurn[]>([]);
  const [isRunning, setIsRunning] = useState(false);
  const nextTurnId = useRef(0);

  async function runAgent(turnId: number, submittedInput: string) {
    try {
      for await (const event of agent.run(submittedInput)) {
        if (event.type === "message.delta") {
          setTurns((currentTurns) =>
            currentTurns.map((turn) =>
              turn.id === turnId ? { ...turn, response: turn.response + event.text } : turn,
            ),
          );
          continue;
        }

        if (event.type === "message.completed") {
          setTurns((currentTurns) =>
            currentTurns.map((turn) =>
              turn.id === turnId ? { ...turn, status: "completed" } : turn,
            ),
          );
          return;
        }

        setTurns((currentTurns) =>
          currentTurns.map((turn) =>
            turn.id === turnId ? { ...turn, status: "error", error: event.error.message } : turn,
          ),
        );
        return;
      }
    } catch (error) {
      setTurns((currentTurns) =>
        currentTurns.map((turn) =>
          turn.id === turnId ? { ...turn, status: "error", error: getErrorMessage(error) } : turn,
        ),
      );
    } finally {
      setIsRunning(false);
    }
  }

  useInput(
    (character, key) => {
      if (key.return) {
        if (!input) {
          return;
        }

        const submittedInput = input;
        const turnId = nextTurnId.current;
        nextTurnId.current += 1;

        setTurns((currentTurns) => [
          ...currentTurns,
          {
            id: turnId,
            input: submittedInput,
            response: "",
            status: "running",
          },
        ]);
        setInput("");
        setIsRunning(true);
        void runAgent(turnId, submittedInput);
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
    { isActive: !isRunning },
  );

  return (
    <Box flexDirection="column">
      <Text>daijob</Text>
      <Text> </Text>

      {turns.map((turn) => (
        <Box key={turn.id} flexDirection="column">
          <Text>› {turn.input}</Text>
          <Text> </Text>
          {turn.response ? <Text>echo: {turn.response}</Text> : null}
          {turn.status === "error" ? <Text color="red">error: {turn.error}</Text> : null}
          <Text> </Text>
        </Box>
      ))}

      <Text>
        › {input}
        {isRunning ? "" : "_"}
      </Text>
    </Box>
  );
}
