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
  await page.getByRole("button", { name: "添加岗位" }).click();
  await page.getByLabel("岗位名称").fill("目标岗位");
  await page.getByLabel("公司（可选）").fill("招聘单位");
  await page
    .getByLabel("岗位描述（JD，可选）")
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
  await page.getByRole("button", { name: "为此岗位新建简历" }).click();
  await expect(page.getByRole("dialog", { name: "新建简历" })).toBeVisible();
  await page.getByRole("button", { name: "创建并编辑" }).click();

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
test("列表读取失败时显示重试，恢复后只保留一个新建入口", async ({ page }) => {
  for (const [path, api, action] of [
    ["jobs", "jobs/workspace", "添加岗位"],
    ["resumes", "resumes", "新建简历"],
  ] as const) {
    await page.route("**/api/" + api, (route) => route.abort(), { times: 1 });
    await page.goto("/" + path);
    const retry = page.getByRole("alert").getByRole("button", { name: "重试" });
    await expect(retry).toBeVisible();
    const create = page.getByRole("button", { name: action, exact: true });
    await expect(create).toHaveCount(0);
    await retry.click();
    await expect(create).toHaveCount(1);
    await expect(create).toBeVisible();
  }
});

test("窄屏预览整页简历，撤回定制前确认覆盖范围", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const baseURL = process.env.DAIJOB_E2E_FACTS_URL;
  if (!baseURL) throw new Error("找不到本地服务");
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto(new URL("/resumes", baseURL).href);
  await page.getByRole("button", { name: "新建简历", exact: true }).click();
  await page.getByLabel("简历标题").fill("经历整理");
  await page.getByRole("button", { name: "创建并编辑" }).click();
  const skills = page.locator("label").filter({ hasText: "专业技能" });
  await expect(skills.first()).toBeVisible();
  const before = await skills.allTextContents();
  expect(before.length).toBeGreaterThanOrEqual(2);
  await skills.first().locator("..").getByRole("button", { name: "下移" }).click();
  await expect(skills).toHaveText([...before.slice(0, 2).reverse(), ...before.slice(2)]);
  await page.getByText("A4 预览", { exact: true }).click();
  const paper = page.getByRole("region", { name: "A4 实时预览" });
  await expect(paper).toBeVisible();
  await paper.getByRole("button", { name: "原始大小" }).click();
  await expect(paper.getByRole("button", { name: "适合窗口" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(375);
  await paper.getByRole("button", { name: "适合窗口" }).click();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(375);
  await page.getByText("编辑", { exact: true }).click();
  await expect(paper).toBeHidden();
  await page.getByRole("button", { name: "AI 定制" }).click();
  await page.getByRole("button", { name: "应用到简历" }).click();
  const undo = page.getByRole("button", { name: "撤回本次定制" });
  await undo.click();
  await expect(page.getByText("定制后手动改过的内容也会被覆盖。")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(undo).toBeVisible();
  await undo.click();
  await page.getByRole("button", { name: "确认撤回" }).click();
  await expect(undo).toBeHidden();
  expect(errors).toEqual([]);
});
