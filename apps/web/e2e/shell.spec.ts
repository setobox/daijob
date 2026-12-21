import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";

test.use({ baseURL: process.env.DAIJOB_E2E_URL });

const screens = new URL("../../../test-results/screens/shell/", import.meta.url);
const primaryPages = [
  { title: "事实库", file: "facts", action: "导入旧简历" },
  { title: "岗位", file: "jobs", action: "添加岗位" },
  { title: "简历", file: "resumes", action: "新建简历" },
];
const sizes = [
  { width: 1440, height: 900 },
  { width: 1280, height: 800 },
];
const themes = [
  { mode: "light", label: "浅色" },
  { mode: "dark", label: "深色" },
];

for (const size of sizes) {
  for (const { mode, label } of themes) {
    test(`${size.width}×${size.height} ${label}的断线提示显示启动命令`, async ({ page }) => {
      await page.setViewportSize(size);
      await page.emulateMedia({ colorScheme: mode === "dark" ? "dark" : "light" });
      await page.route("**/api/health", (route) => route.abort());
      await page.goto("/");
      await expect(page.getByRole("alert")).toContainText("在终端运行 daijob 启动");
      const suffix = `${size.width}x${size.height}-${mode}.png`;
      await page.screenshot({
        path: fileURLToPath(new URL(`offline-${suffix}`, screens)),
        animations: "disabled",
      });
    });

    test(`${size.width}×${size.height} ${label}界面完整呈现`, async ({ page }) => {
      await page.setViewportSize(size);
      await page.goto("/settings");
      await page.getByText(label, { exact: true }).click();
      await expect(page.getByRole("radio", { name: label })).toBeChecked();
      await expect(page.locator("html")).toHaveAttribute("data-theme", mode);
      const sidebar = page.getByRole("complementary");
      const navigation = page.getByRole("navigation", { name: "主导航" });
      await expect(navigation.getByRole("link")).toHaveCount(3);
      const suffix = `${size.width}x${size.height}-${mode}.png`;

      await page.screenshot({
        path: fileURLToPath(new URL(`settings-${suffix}`, screens)),
        animations: "disabled",
      });

      for (const { title, file, action } of primaryPages) {
        await navigation.getByRole("link", { name: title, exact: true }).click();
        await expect(page.getByRole("heading", { name: title, level: 1 })).toBeVisible();
        await expect(navigation.getByRole("link", { name: title, exact: true })).toHaveAttribute(
          "aria-current",
          "page",
        );
        if (action) {
          await expect(page.getByRole("button", { name: action }).first()).toBeVisible();
        }
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(size.width);
        await page.mouse.move(size.width - 2, size.height - 2);
        await page.screenshot({
          path: fileURLToPath(new URL(`${file}-${suffix}`, screens)),
          animations: "disabled",
        });
      }

      if (size.width === 1440) {
        await navigation.getByRole("link", { name: "事实库" }).click();
        await page.getByRole("button", { name: "展开侧栏" }).click();
        if (mode === "light") {
          await expect(sidebar.getByText("本地服务已连接")).toBeVisible();
          await page.mouse.move(size.width - 2, size.height - 2);
          await page.screenshot({
            path: fileURLToPath(new URL("sidebar-expanded-1440x900-light.png", screens)),
            animations: "disabled",
          });
        }
        await page.keyboard.press("Control+j");
        const drawer = page.getByRole("dialog", { name: "AI 助手" });
        await expect(drawer).toBeVisible();
        await page.mouse.move(size.width - 2, size.height - 2);
        await page.screenshot({
          path: fileURLToPath(new URL(`assistant-${suffix}`, screens)),
          animations: "disabled",
        });
      }
    });
  }
}

test("断开时可关闭警告，重试成功后更新侧栏状态", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ colorScheme: "light" });
  await page.route("**/api/health", (route) => route.abort());
  await page.goto("/jobs");
  const status = page.getByRole("complementary").getByRole("status");
  const warning = page.getByRole("alert");
  await expect(status).toHaveText("本地服务未连接");
  await expect(warning).toContainText("在终端运行 daijob 启动");
  await page.getByRole("button", { name: "关闭连接警告" }).click();
  await expect(warning).toHaveCount(0);
  await page.reload();
  await expect(warning).toBeVisible();
  await page.unroute("**/api/health");
  await page.getByRole("button", { name: "重试" }).click();
  await expect(status).toHaveText("本地服务已连接");
  await expect(warning).toHaveCount(0);
});

test("窄屏可从顶部导航进入设置并切换主题与动效", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/");
  await page.getByRole("button", { name: "展开侧栏" }).click();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByRole("button", { name: "收起侧栏" })).toHaveCount(0);
  await page.getByRole("link", { name: "设置", exact: true }).click();
  await page.getByText("深色", { exact: true }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.getByText("减弱", { exact: true }).click();
  await expect(page.locator("html")).toHaveAttribute("data-reduced-motion", "1");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.getByRole("button", { name: "收起侧栏" }).click();
});
