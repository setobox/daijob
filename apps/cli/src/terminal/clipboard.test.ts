import { expect, it, vi } from "vite-plus/test";
import { createClipboard, type RunClipboardCommand } from "./clipboard.ts";

it.each(["win32", "linux"] as const)(
  "uses literal stdin and UTF-8 for %s Windows clipboard integration",
  async (platform) => {
    const execute = vi.fn<RunClipboardCommand>(async () => "中文👩‍💻\n/quit");
    const clipboard = createClipboard(
      execute,
      platform,
      platform === "linux" ? { WSL_DISTRO_NAME: "test" } : {},
    );
    expect(execute).not.toHaveBeenCalled();
    expect(await clipboard.read()).toBe("中文👩‍💻\n/quit");
    const text = "中文👩‍💻\n`$(Write-Output secret)'; /quit";
    await clipboard.write(text);
    expect(execute.mock.calls[0]?.[0]).toMatchObject({ file: "powershell.exe" });
    const command = execute.mock.calls[1]?.[0];
    expect(command?.input).toBe(text);
    expect(command?.args.join(" ")).not.toContain(text);
    expect(command?.args.join(" ")).toContain("UTF8Encoding");
    expect(command?.args.join(" ")).toContain("Set-Clipboard -Value $text");
  },
);
it("propagates clipboard failures without fabricating copied or pasted content", async () => {
  const clipboard = createClipboard(
    async () => {
      throw new Error("clipboard unavailable");
    },
    "win32",
    {},
  );
  await expect(clipboard.read()).rejects.toThrow("clipboard unavailable");
  await expect(clipboard.write("保留草稿")).rejects.toThrow("clipboard unavailable");
});
