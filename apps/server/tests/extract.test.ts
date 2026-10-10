import { test, expect } from "vite-plus/test";
import { readFile } from "node:fs/promises";
import { extractDocument } from "../src/extract.js";
test("import accepts Unicode text and DOCX while rejecting damaged and unsupported files", async () => {
  expect(await extractDocument("经历.md", Buffer.from("# 项目\n\n支付接口实现"))).toContain(
    "支付接口",
  );
  expect(await extractDocument("经历.txt", Buffer.from("中文个人资料"))).toBe("中文个人资料");
  expect(
    await extractDocument(
      "经历.docx",
      await readFile(new URL("./fixtures/sample.docx", import.meta.url)),
    ),
  ).toContain("负责支付流程设计");
  await expect(extractDocument("bad.txt", Buffer.from([0xff, 0xfe]))).rejects.toThrow("无法解析");
  await expect(extractDocument("bad.docx", Buffer.from("broken"))).rejects.toThrow("无法解析");
  await expect(extractDocument("image.png", Buffer.from("image"))).rejects.toThrow("支持 MD");
  await expect(extractDocument("empty.txt", Buffer.alloc(0))).rejects.toThrow("非空");
});
