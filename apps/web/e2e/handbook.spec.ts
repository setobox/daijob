import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";

test.use({ baseURL: process.env.DAIJOB_E2E_URL });

const screens = new URL("../../../test-results/screens/handbook/", import.meta.url);
const sizes = [
  { width: 1440, height: 900 },
  { width: 1280, height: 800 },
  { width: 390, height: 844 },
];

for (const size of sizes) {
  for (const colorScheme of ["light", "dark"] as const) {
    const suffix = `${size.width}x${size.height}-${colorScheme}`;
    test(`工作台引导和手册 ${suffix}`, async ({ page }) => {
      const errors: string[] = [];
      page.on("pageerror", (error) => errors.push(error.message));
      page.on("console", (event) => {
        if (event.type() === "error") errors.push(event.text());
      });
      page.on("response", (response) => {
        if (response.status() >= 400) errors.push(response.url());
      });
      await page.setViewportSize(size);
      await page.emulateMedia({ colorScheme });
      async function capture(name: string) {
        await expect(page.locator("html")).toHaveAttribute("data-theme", colorScheme);
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(size.width);
        await page.screenshot({
          path: fileURLToPath(new URL(`${name}-${suffix}.png`, screens)),
          animations: "disabled",
        });
      }
      await page.goto("/facts");
      await expect(page.getByText("添加第一条经历")).toBeVisible();
      await capture("guide");
      await page.getByRole("button", { name: "下一步" }).click();
      await expect(page.getByRole("link", { name: "添加目标岗位" })).toHaveAttribute(
        "href",
        "/jobs?new=1",
      );
      await page.getByRole("button", { name: "选项目与同步" }).click();
      await page.getByRole("button", { name: "完成引导" }).click();
      await page.reload();
      await expect(page.getByRole("button", { name: "重看引导" })).toBeVisible();
      await page.goto("/settings");
      await expect(page.getByLabel("API 密钥")).toBeVisible();
      await capture("settings");
      await page.getByRole("button", { name: "重看引导" }).click();
      await expect(page.getByRole("dialog", { name: "入门引导" })).toBeVisible();
      await expect(page.getByRole("button", { name: "录入经历" })).toBeFocused();
      await page.keyboard.press("Escape");
      await expect(page.getByRole("dialog")).toHaveCount(0);
      await expect(page.getByRole("button", { name: "重看引导" })).toBeFocused();
      await expect(page.getByRole("link", { name: "使用手册" })).toHaveAttribute(
        "href",
        "/docs/index.html",
      );
      await page.goto("/docs/index.html");
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await capture("home");
      await page.getByRole("link", { name: "对照修改前后的内容" }).click();
      await expect(page.getByRole("heading", { name: "同步经历", exact: true })).toBeInViewport();
      await expect(page.locator("figure img")).toBeVisible();
      await capture("sync");
      await page.keyboard.press("Control+k");
      const search = page.getByRole("searchbox");
      await search.fill("不存在的查询条目");
      await expect(page.getByText(/没有相关内容/)).toBeVisible();
      await search.fill("备份与恢复");
      await page.keyboard.press("Enter");
      await expect(page).toHaveURL(/privacy\.html#/);
      await capture("article");
      if (size.width === 390) await page.getByRole("button", { name: "目录" }).click();
      await page.getByRole("navigation", { name: "章节" }).getByText("更新记录").click();
      await expect(page.getByRole("heading", { name: "更新记录" })).toBeVisible();
      await page.getByRole("button", { name: "切换主题" }).click();
      await expect(page.locator("html")).toHaveAttribute(
        "data-theme",
        colorScheme === "dark" ? "light" : "dark",
      );
      expect(errors).toEqual([]);
    });
  }
}

test("导入后可以配置识别服务，校验失败不保存", async ({ page }) => {
  await page.goto("/settings?import=2389bd10-cf05-49ff-a064-61ad11a7d7cc");
  const field = page.getByLabel("识别服务地址");
  await expect(field).toBeVisible();
  await field.fill("http://example.org/v1");
  await page.getByLabel("识别模型", { exact: true }).fill("local");
  await page.getByRole("button", { name: "保存识别配置" }).click();
  await expect(page.getByRole("alert")).toContainText("HTTPS");
  await expect(page.getByRole("link", { name: "返回导入核对" })).toHaveAttribute(
    "href",
    "/facts/import/2389bd10-cf05-49ff-a064-61ad11a7d7cc",
  );
});

test("读取识别配置失败后可重试并保存", async ({ page }) => {
  let attempt = 0;
  let saved = false;
  let resumeRequest = () => {};
  const response = new Promise<void>((resolve) => {
    resumeRequest = resolve;
  });
  const config = {
    endpoint: "http://127.0.0.1:11434/v1",
    model: "local",
    envName: "CAREER_KEY",
    supportsImages: false,
  };
  await page.route("**/api/settings/provider", async (route) => {
    if (route.request().method() === "PUT") {
      const { envName, ...values } = config;
      expect(route.request().postDataJSON()).toEqual({
        ...values,
        credential: { kind: "env", name: envName },
        expectedRevision: null,
      });
      saved = true;
      await route.fulfill({ json: { saved } });
      return;
    }
    if (++attempt === 1) {
      await response;
      await route.fulfill({ status: 503, json: {} });
      return;
    }
    await route.fulfill({ json: saved ? { ...config, revision: 1 } : null });
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/settings");
  await page.getByRole("button", { name: /^简历识别/ }).click();
  const loading = page.getByRole("status", { name: "正在读取识别配置" });
  await expect(loading).toBeVisible();
  await expect(loading.locator("span").first()).toBeVisible();
  await expect(loading.locator("..").locator("..")).toHaveCSS("opacity", "1");
  await loading.evaluate((element) => element.scrollIntoView({ block: "center" }));
  await page.screenshot({
    path: fileURLToPath(new URL("loading.png", screens)),
    animations: "disabled",
  });
  resumeRequest();
  await expect(page.getByText("无法读取识别配置，请检查本地服务。")).toBeVisible();
  await page
    .getByRole("button", { name: "重试" })
    .evaluate((element) => element.scrollIntoView({ block: "center" }));
  await page.screenshot({
    path: fileURLToPath(new URL("retry.png", screens)),
    animations: "disabled",
  });
  await page.getByRole("button", { name: "重试" }).click();
  await page.getByLabel("识别服务地址").fill(config.endpoint);
  await page.getByLabel("识别模型", { exact: true }).fill(config.model);
  await page.getByLabel("密钥环境变量名").fill(config.envName);
  await page.getByRole("button", { name: "保存识别配置" }).click();
  await expect(page.getByText("已保存识别配置，下一次识别时使用")).toBeVisible();
  await page.reload();
  await page.getByRole("button", { name: /^简历识别/ }).click();
  await expect(page.getByLabel("识别服务地址")).toHaveValue(config.endpoint);
  expect(saved).toBe(true);
});
