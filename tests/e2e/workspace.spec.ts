import { test, expect } from "@playwright/test";
test("新资料草稿可恢复，撤回编辑不遗留旧草稿", async ({ page, request }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "新建资料" }).click();
  await page.getByLabel("标题", { exact: true }).fill("尚未提交的新经历");
  await page.getByLabel("经历与细节").fill("资料事实原文");
  await expect(page.getByText("草稿已自动保存")).toBeVisible();
  await page.reload();
  await page.getByRole("button", { name: "新建资料" }).click();
  await expect(page.getByLabel("标题", { exact: true })).toHaveValue("尚未提交的新经历");
  await page.getByRole("button", { name: "保存版本" }).click();
  await expect(page.getByText("所有修改已保存")).toBeVisible();
  await page.getByLabel("经历与细节").fill("暂时的编辑");
  await expect(page.getByText("草稿已自动保存")).toBeVisible();
  await page.getByLabel("经历与细节").fill("资料事实原文");
  await expect(page.getByText("草稿已自动保存")).toBeVisible();
  const all = (await (await request.get("/api/entries")).json()) as {
    draft: unknown;
    revision: { content: { title: string } };
  }[];
  expect(all.find((e) => e.revision.content.title === "尚未提交的新经历")?.draft).toBeNull();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("link", { name: "设置", exact: true }).click();
  await expect(page.getByRole("heading", { name: "设置" })).toBeVisible();
});
test("资料可创建、保存独立历史和恢复", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "新建资料" }).click();
  await page.getByLabel("标题", { exact: true }).fill("商城小程序");
  await page.getByLabel("经历与细节").fill("负责购物车与支付流程，使用 Vue 和 TypeScript。");
  await page.getByLabel("标签", { exact: true }).fill("Vue、小程序");
  await page.getByRole("button", { name: "保存版本" }).click();
  await expect(page.getByText("所有修改已保存")).toBeVisible();
  await page.getByLabel("经历与细节").fill("负责购物车、支付与退款流程，使用 Vue 和 TypeScript。");
  await expect(page.getByText("草稿已自动保存")).toBeVisible();
  await page.reload();
  await page
    .getByRole("button")
    .filter({ has: page.getByRole("heading", { name: "商城小程序" }) })
    .click();
  await expect(page.getByLabel("经历与细节")).toHaveValue(/退款/);
  await page.getByRole("button", { name: "保存版本" }).click();
  await expect(page.getByRole("button", { name: "历史 · 2" })).toBeVisible();
  await page.getByRole("button", { name: "历史 · 2" }).click();
  await page.getByRole("button", { name: "将左侧版本恢复为新版本" }).click();
  await expect(page.getByLabel("经历与细节")).toHaveValue(
    "负责购物车与支付流程，使用 Vue 和 TypeScript。",
  );
  await expect(page.getByRole("button", { name: "历史 · 3" })).toBeVisible();
  await page.getByRole("button", { name: "关闭编辑" }).click();
  await page.screenshot({ path: "test-results/library.png", fullPage: true });
});
