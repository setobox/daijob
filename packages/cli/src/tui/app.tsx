import type { Agent } from "@daijob/agent";
import { Box, Text, useApp, useInput } from "ink";
import { useEffect, useRef, useState } from "react";

interface ConversationTurn {
  id: number;
  input: string;
  response: string;
  status: "running" | "completed" | "cancelled" | "error";
  error?: string;
}

interface AppProps {
  agent: Agent;
}

function getErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function App({ agent }: AppProps) {
  const { exit } = useApp();
  const [input, setInput] = useState("");
  const [turns, setTurns] = useState<ConversationTurn[]>([]);
  const [isRunning, setIsRunning] = useState(false);
  const activeRequest = useRef<AbortController | undefined>(undefined);
  const nextTurnId = useRef(0);

  useEffect(
    () => () => {
      activeRequest.current?.abort();
    },
    [],
  );

  async function runAgent(turnId: number, submittedInput: string, controller: AbortController) {
    try {
      for await (const event of agent.run(submittedInput, { signal: controller.signal })) {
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
            turn.id === turnId
              ? controller.signal.aborted
                ? { ...turn, status: "cancelled" }
                : { ...turn, status: "error", error: event.error.message }
              : turn,
          ),
        );
        return;
      }
    } catch (error) {
      setTurns((currentTurns) =>
        currentTurns.map((turn) =>
          turn.id === turnId
            ? controller.signal.aborted
              ? { ...turn, status: "cancelled" }
              : { ...turn, status: "error", error: getErrorMessage(error) }
            : turn,
        ),
      );
    } finally {
      if (activeRequest.current === controller) {
        activeRequest.current = undefined;
      }
      setIsRunning(false);
    }
  }

  useInput((character, key) => {
    if (key.escape) {
      if (isRunning) {
        activeRequest.current?.abort();
      } else {
        exit();
      }
      return;
    }

    if (isRunning) {
      return;
    }

    if (key.return) {
      const submittedInput = input.trim();
      if (!submittedInput) {
        return;
      }

      const turnId = nextTurnId.current;
      const controller = new AbortController();
      nextTurnId.current += 1;
      activeRequest.current = controller;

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
      void runAgent(turnId, submittedInput, controller);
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

      {turns.map((turn) => (
        <Box key={turn.id} flexDirection="column">
          <Text>› {turn.input}</Text>
          <Text> </Text>
          {turn.response ? <Text>{turn.response}</Text> : null}
          {turn.status === "cancelled" ? <Text color="yellow">已取消</Text> : null}
          {turn.status === "error" ? <Text color="red">错误：{turn.error}</Text> : null}
          <Text> </Text>
        </Box>
      ))}

      <Text>
        › {input}
        {isRunning ? "" : "_"}
      </Text>
      <Text dimColor>{isRunning ? "Esc 取消" : "Enter 发送 · Esc 退出"}</Text>
    </Box>
  );
}
