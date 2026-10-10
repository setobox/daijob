import { execFile } from "node:child_process";

export type Clipboard = { read(): Promise<string>; write(text: string): Promise<void> };
export type ClipboardCommand = { file: string; args: string[]; input?: string };
export type RunClipboardCommand = (command: ClipboardCommand) => Promise<string>;
const run: RunClipboardCommand = ({ file, args, input }) =>
  new Promise((resolve, reject) => {
    const child = execFile(
      file,
      args,
      { encoding: "utf8", windowsHide: true, timeout: 5000, maxBuffer: 4 * 1024 * 1024 },
      (error, output) => (error ? reject(error) : resolve(output)),
    );
    child.stdin?.on("error", () => {});
    child.stdin?.end(input ?? "");
  });

/** Read only on an explicit paste gesture; clipboard content is never interpolated into code. */
export function createClipboard(
  execute: RunClipboardCommand = run,
  platform = process.platform,
  env: NodeJS.ProcessEnv = process.env,
): Clipboard {
  const windows = platform === "win32" || Boolean(env.WSL_DISTRO_NAME);
  function command(write: boolean, input?: string): ClipboardCommand {
    if (windows)
      return {
        file: "powershell.exe",
        args: [
          "-NoLogo",
          "-NoProfile",
          "-NonInteractive",
          "-Command",
          "$ErrorActionPreference = 'Stop'; [Console]::InputEncoding = [Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false); " +
            (write
              ? "$text = [Console]::In.ReadToEnd(); Set-Clipboard -Value $text"
              : "[Console]::Write([string](Get-Clipboard -Raw))"),
        ],
        ...(input === undefined ? {} : { input }),
      };
    if (platform === "darwin")
      return {
        file: write ? "pbcopy" : "pbpaste",
        args: [],
        ...(input === undefined ? {} : { input }),
      };
    return {
      file: env.WAYLAND_DISPLAY ? (write ? "wl-copy" : "wl-paste") : "xclip",
      args: env.WAYLAND_DISPLAY
        ? write
          ? []
          : ["--no-newline"]
        : ["-selection", "clipboard", ...(write ? [] : ["-o"])],
      ...(input === undefined ? {} : { input }),
    };
  }
  return {
    read: () => execute(command(false)),
    write: async (text) => {
      await execute(command(true, text));
    },
  };
}
