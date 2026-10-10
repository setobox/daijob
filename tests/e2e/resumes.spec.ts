import { test, expect } from "@playwright/test";
test("两份导入合并、多岗位关联更新和不可变 PDF", async ({ page, request }) => {
  await page.goto("/");
  const upload = async (text: string, name: string) =>
    page
      .locator("input[type=file]")
      .first()
      .setInputFiles({ name, mimeType: "text/markdown", buffer: Buffer.from(text) });
  await upload("# 项目经历\n## 验收商城\n负责 Vue 支付交互。", "frontend.md");
  await page.getByRole("button", { name: "确认保存", exact: true }).click();
  await expect(page.getByText("导入确认完成。")).toBeVisible();
  await upload("# 项目经历\n## 验收商城\n负责 Vue 支付交互及 Node 接口联调。", "fullstack.md");
  await expect(page.getByText("发现相似资料，请检查是否应该合并。")).toBeVisible();
  await page.getByRole("combobox", { name: "合并到已有资料（可选）" }).fill("验收商城");
  await page.getByRole("option", { name: "验收商城", exact: true }).click();
  await page.getByRole("button", { name: "确认合并" }).click();
  const entries = (await (await request.get("/api/entries")).json()) as {
    id: string;
    revisionId: string;
    revision: { content: { title: string } };
  }[];
  const entry = entries.find((e) => e.revision.content.title === "验收商城")!;
  expect(entries.filter((e) => e.revision.content.title === "验收商城")).toHaveLength(1);
  await page.goto("/resumes");
  for (const role of ["验收前端版", "验收全栈版"]) {
    await page.getByRole("button", { name: "新建简历" }).click();
    await page.getByLabel("简历名称").fill(role);
    await page.getByLabel("目标岗位", { exact: true }).fill(role);
    await page.getByRole("combobox", { name: "选择资料" }).fill("验收商城");
    await page.getByRole("option", { name: /验收商城/ }).click();
    await page.getByRole("button", { name: "加入简历", exact: true }).click();
    await page.getByLabel("仅修改当前岗位表达").fill(`${role}：负责支付模块。`);
    await page.getByRole("button", { name: "保存简历版本" }).click();
    await expect(page.getByText("简历版本已保存。")).toBeVisible();
  }
  await expect(page.getByRole("button", { name: "Jev 评估" })).toHaveCount(0);
  await page.getByRole("button", { name: "预览与导出" }).click();
  await page.getByLabel("投递备注").fill("脱敏公司");
  await page.getByRole("button", { name: "导出 PDF", exact: true }).click();
  const download = page.getByRole("link", { name: "下载原文件" });
  await expect(download).toBeVisible();
  const url = (await download.getAttribute("href"))!;
  const original = await (await request.get(url)).body();
  expect(original.subarray(0, 4).toString()).toBe("%PDF");
  await page.goto(`/?entry=${entry.id}`);
  await page.getByLabel("经历与细节").fill("支付接口响应耗时降低 20%，同时完成退款流程。");
  await page.getByRole("button", { name: "保存版本" }).click();
  await expect(page.getByText("所有修改已保存")).toBeVisible();
  await page.goto("/resumes");
  await expect(page.getByText("2 份简历有资料更新")).toBeVisible();
  await page.getByRole("button", { name: "比较全部更新" }).click();
  const proposals = page.locator(".proposal-card");
  await expect(proposals).toHaveCount(2);
  for (let i = 0; i < 2; i++) {
    const card = proposals.nth(i);
    const before = await card.locator("label pre").textContent();
    await card.getByLabel("确认后的岗位表达").fill(`${before} 支付响应耗时降低 20%。`);
    await card.getByRole("checkbox").check();
  }
  await page.getByRole("button", { name: "批量确认 2 项" }).click();
  await expect(page.getByRole("heading", { name: "确认关联更新" })).toHaveCount(0);
  await expect(page.getByText("2 份简历有资料更新")).toHaveCount(0);
  const after = (await (await request.get("/api/resumes")).json()) as {
    revision: { content: { title: string; blocks: { expression: string }[] } };
  }[];
  for (const r of after.filter((r) => r.revision.content.title.startsWith("验收")))
    expect(r.revision.content.blocks[0]?.expression).toContain(r.revision.content.title);
  expect((await (await request.get(url)).body()).equals(original)).toBe(true);
  await page.screenshot({ path: "test-results/resumes.png", fullPage: true });
});
test("Agent 展示来源并仅在确认后修改资料", async ({ page, request }) => {
  const response = await request.post("/api/entries", {
    data: { kind: "project", title: "Agent 脱敏商城", body: "使用 Vue 实现支付流程。" },
  });
  const entry = (await response.json()) as { id: string; revisionId: string };
  await page.goto(`/agent?entry=${entry.id}`);
  await page.getByLabel("发送给助手").fill("请改写商城项目中的 Vue 支付经历");
  await page.getByRole("button", { name: "发送" }).click();
  await expect(page.getByRole("button", { name: "查看待确认修改 · 1" })).toBeVisible();
  await expect(page.locator(".source-card").first()).toBeVisible();
  const before = (await (await request.get(`/api/entries/${entry.id}`)).json()) as {
    revisionId: string;
  };
  expect(before.revisionId).toBe(entry.revisionId);
  await page.getByRole("button", { name: "查看待确认修改 · 1" }).click();
  await page.getByRole("button", { name: "确认这项" }).click();
  await expect(page.getByText("已确认更新，并保存了新版本。")).toBeVisible();
  const after = (await (await request.get(`/api/entries/${entry.id}`)).json()) as {
    revisionId: string;
  };
  expect(after.revisionId).not.toBe(entry.revisionId);
  await page.screenshot({ path: "test-results/agent.png", fullPage: true });
  await page.goto("/settings");
  await page.getByText("配置 TypeSafe 官方服务").click();
  await page.getByLabel("TypeSafe API Key").fill("test-disabled-key");
  await page.getByRole("button", { name: "保存设置" }).click();
  await expect(page.getByText("设置已保存。")).toBeVisible();
  await expect(page.getByLabel("启用 Jev 重排与简历评估")).not.toBeChecked();
  await page.goto("/resumes");
  await expect(page.getByRole("button", { name: "Jev 评估" })).toHaveCount(0);
});
