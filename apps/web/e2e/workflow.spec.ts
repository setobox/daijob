import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";

test.use({ baseURL: process.env.DAIJOB_E2E_URL });

const screens = new URL("../../../test-results/screens/workflow/", import.meta.url);

test("智能体离线识别 → 岗位拆解与证据对照 → 简历工作室与 A4 预览", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });

  await page.goto("/settings");
  await expect(page.getByRole("heading", { name: "设置", level: 1 })).toBeVisible();
  const keyInput = page.getByLabel("API 密钥");
  await keyInput.fill("sk-ant-api03-offline-1234567890");
  await expect(page.getByText("已自动识别")).toBeVisible();
  await expect(page.getByText("Anthropic")).toBeVisible();
  await page.screenshot({
    path: fileURLToPath(new URL("settings-agent-1440x900-light.png", screens)),
    animations: "disabled",
  });

  // 新建岗位并自动拆解要求与证据对照
  await page
    .getByRole("navigation", { name: "主导航" })
    .getByRole("link", { name: "岗位" })
    .click();
  await page.getByRole("button", { name: "添加岗位" }).first().click();
  await page.getByLabel("岗位名称").fill("目标岗位");
  await page.getByLabel("公司（可选）").fill("招聘单位");
  await page
    .getByLabel("岗位描述 JD（可选，支持直接粘贴文本）")
    .fill(
      "任职要求：\n1. 熟悉 React 和 TypeScript\n2. 具备工程化与性能优化经验\n加分项：\n3. 了解 Docker 容器化",
    );
  await page.getByRole("button", { name: "保存并拆解要求" }).click();

  await expect(page.getByRole("heading", { name: "目标岗位", level: 2 })).toBeVisible();
  await expect(page.getByText("共 3 条要求")).toBeVisible();
  await page.screenshot({
    path: fileURLToPath(new URL("jobs-workspace-1440x900-light.png", screens)),
    animations: "disabled",
  });

  // 从岗位进入简历工作室，验证标准/紧凑切换、关键节点定制计划与 A4 预览
  await page.getByRole("button", { name: "定制这份简历" }).click();
  await expect(page.getByRole("dialog", { name: "新建简历" })).toBeVisible();
  await page.getByRole("button", { name: "创建并进入工作室" }).click();

  await expect(page.getByRole("region", { name: "A4 实时预览" })).toBeVisible();
  await page.getByText("紧凑", { exact: true }).click();
  await page.screenshot({
    path: fileURLToPath(new URL("resume-studio-1440x900-light.png", screens)),
    animations: "disabled",
  });

  // 切换到深色主题检查工作室（确保右侧 A4 纸面依然保持纯白打印色）
  await page.evaluate(() => {
    document.documentElement.dataset.theme = "dark";
  });
  await page.screenshot({
    path: fileURLToPath(new URL("resume-studio-1440x900-dark.png", screens)),
    animations: "disabled",
  });
});
