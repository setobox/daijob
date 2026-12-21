import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";

test.use({ baseURL: process.env.DAIJOB_E2E_FACTS_URL });

test("更新经历前可查看差异，确认时重新核对版本", async ({ page, request }) => {
  const titles = ["投递版本 A", "投递版本 B"];
  for (const title of titles) {
    const result = await request.post("/api/resumes", { data: { title } });
    expect(result.status()).toBe(201);
  }
  async function add(name: string) {
    const result = await request.post("/api/profile/facts", {
      data: {
        id: randomUUID(),
        expectedRevision: null,
        draft: { type: "skill", fields: { name }, items: {} },
      },
    });
    expect(result.ok(), await result.text()).toBe(true);
  }
  await add("需求分析");
  await page.goto("/resumes");
  await page.getByRole("button", { name: "同步经历" }).click();
  const panel = page.getByRole("dialog", { name: "从事实库同步经历" });
  const select = panel.getByRole("checkbox");
  await expect(select).toHaveCount(2);
  await select.first().click();
  await panel
    .getByText(/查看明细/)
    .first()
    .click();
  await expect(panel.getByText(/新增 · 需求分析/).first()).toBeVisible();
  for (const [width, height, colorScheme] of [
    [1440, 900, "light"],
    [1280, 800, "dark"],
    [390, 844, "light"],
    [390, 844, "dark"],
  ] as const) {
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ colorScheme });
    await expect(page.locator("html")).toHaveAttribute("data-theme", colorScheme);
    const box = await panel.boundingBox();
    expect(box && box.x >= 0 && box.width + box.x <= width).toBe(true);
    await page.screenshot({
      path: fileURLToPath(
        new URL(
          `../../../test-results/screens/handbook/sync-${width}-${colorScheme}.png`,
          import.meta.url,
        ),
      ),
      animations: "disabled",
    });
  }
  await add("项目复盘");
  await panel.getByRole("button", { name: "同步 1 份" }).click();
  await expect(panel.getByRole("alert")).toContainText("已变化");
  await panel.getByRole("button", { name: "重新查看" }).click();
  await expect(panel.getByText(/新增 2 条/)).toHaveCount(2);
  await select.first().click();
  await select.last().click();
  await panel.getByRole("button", { name: "同步 2 份" }).click();
  await expect(panel).toBeHidden();
  await page.getByRole("button", { name: "同步经历" }).click();
  await expect(panel.getByText("没有可同步的变化。")).toBeVisible();
});
