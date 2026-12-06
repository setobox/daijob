import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";

test.use({ baseURL: process.env.DAIJOB_E2E_URL });

const screens = new URL("../../../test-results/screens/w0.3/", import.meta.url);
const warningScreens = new URL("../../../test-results/screens/w0.4/", import.meta.url);
const pages = [
  { title: "工作台", file: "workbench" },
  { title: "事实库", file: "facts", action: "导入旧简历" },
  { title: "岗位", file: "jobs", action: "添加岗位" },
  { title: "简历", file: "resumes", action: "新建简历" },
  { title: "设置", file: "settings" },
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
        path: fileURLToPath(new URL(`workbench-offline-${suffix}`, warningScreens)),
        animations: "disabled",
      });
    });

    test(`${size.width}×${size.height} ${label}界面完整呈现`, async ({ page }) => {
      await page.setViewportSize(size);
      await page.goto("/settings");
      await page.getByText(label, { exact: true }).click();
      await expect(page.getByRole("radio", { name: label })).toBeChecked();
      await expect(page.locator("html")).toHaveAttribute("data-theme", mode);
      const navigation = page.getByRole("navigation", { name: "主导航" });
      const suffix = `${size.width}x${size.height}-${mode}.png`;

      for (const { title, file, action } of pages) {
        await navigation.getByRole("link", { name: title, exact: true }).click();
        await expect(page.getByRole("heading", { name: title, level: 1 })).toBeVisible();
        await expect(navigation.getByRole("link", { name: title, exact: true })).toHaveAttribute(
          "aria-current",
          "page",
        );
        if (file === "workbench") {
          await expect(page.getByRole("complementary").getByRole("status")).toHaveText(
            "本地服务已连接",
          );
          const cards = page.getByRole("list", { name: "求职流程" }).getByRole("listitem");
          await expect(cards).toHaveCount(3);
          const boxes = await cards.evaluateAll((items) =>
            items.map((item) => {
              const { height, y } = item.getBoundingClientRect();
              return { height, y };
            }),
          );
          expect(new Set(boxes.map(({ y }) => y)).size).toBe(1);
          expect(Math.max(...boxes.map(({ height }) => height))).toBeLessThanOrEqual(120);
        }
        if (action) {
          await expect(page.getByRole("button", { name: action })).toHaveCount(1);
          await expect(
            page.getByRole("region").getByRole("button", { name: action }),
          ).toBeVisible();
        }
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(size.width);
        await page.mouse.move(size.width - 2, size.height - 2);
        await page.screenshot({
          path: fileURLToPath(new URL(`${file}-${suffix}`, screens)),
          animations: "disabled",
        });
      }

      if (size.width === 1440) {
        await navigation.getByRole("link", { name: "工作台" }).click();
        await page.getByRole("button", { name: "展开侧栏" }).click();
        if (mode === "light") {
          const sidebar = page.getByRole("complementary");
          await expect(sidebar.getByText("本地服务已连接")).toBeVisible();
          const mark = await sidebar.getByRole("img", { name: "Daijob" }).boundingBox();
          const navIcon = await navigation
            .getByRole("link", { name: "工作台" })
            .locator("svg")
            .boundingBox();
          const heading = await page
            .getByRole("heading", { name: "工作台", level: 1 })
            .boundingBox();
          if (!mark || !navIcon || !heading) throw new Error("找不到字标、侧栏图标或页面标题");
          expect(mark.x).toBeCloseTo(navIcon.x, 0);
          expect(
            Math.abs(mark.y + mark.height / 2 - (heading.y + heading.height / 2)),
          ).toBeLessThanOrEqual(1);
          await page.mouse.move(size.width - 2, size.height - 2);
          await page.screenshot({
            path: fileURLToPath(new URL("sidebar-expanded-1440x900-light.png", screens)),
            animations: "disabled",
          });
        }
        await page.keyboard.press("Control+j");
        const drawer = page.getByRole("dialog", { name: "AI 助手" });
        await expect(drawer).toBeVisible();
        expect((await drawer.boundingBox())?.width).toBe(360);
        await expect(drawer.getByRole("textbox", { name: "消息" })).toBeDisabled();
        await expect(drawer.getByRole("button", { name: "发送消息" })).toBeDisabled();
        await page.mouse.move(size.width - 2, size.height - 2);
        await page.screenshot({
          path: fileURLToPath(new URL(`assistant-${suffix}`, screens)),
          animations: "disabled",
        });
        await drawer.getByRole("button", { name: "前往设置" }).click();
        await expect(drawer).toBeHidden();
        await expect(page.getByRole("heading", { name: "设置", level: 1 })).toBeVisible();
      }
    });
  }
}

test("断开时可关闭工作台警告，重试成功后更新侧栏状态", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ colorScheme: "light" });
  await page.route("**/api/health", (route) => route.abort());
  await page.goto("/");
  const status = page.getByRole("complementary").getByRole("status");
  const warning = page.getByRole("alert");
  await expect(status).toHaveText("本地服务未连接");
  await expect(warning).toContainText("在终端运行 daijob 启动");
  await status.hover();
  await expect(page.getByRole("tooltip", { name: "本地服务未连接" })).toBeVisible();
  await page.getByRole("button", { name: "关闭连接警告" }).click();
  await expect(warning).toHaveCount(0);
  await expect(status).toHaveText("本地服务未连接");
  await page.getByRole("link", { name: "岗位", exact: true }).click();
  await page.getByRole("link", { name: "工作台", exact: true }).click();
  await expect(warning).toHaveCount(0);
  await page.reload();
  await expect(warning).toBeVisible();
  await page.unroute("**/api/health");
  await page.getByRole("button", { name: "重试" }).click();
  await expect(status).toHaveText("本地服务已连接");
  await expect(warning).toHaveCount(0);
});

test("从工作台的三步链接到达对应页面", async ({ page }) => {
  const steps = [
    { link: "前往事实库", title: "事实库" },
    { link: "前往岗位", title: "岗位" },
    { link: "前往简历", title: "简历" },
  ];
  await page.goto("/");
  for (const { link, title } of steps) {
    await page.getByRole("link", { name: link }).click();
    await expect(page.getByRole("heading", { name: title, level: 1 })).toBeVisible();
    await page.getByRole("link", { name: "工作台", exact: true }).click();
  }
});

test("窄屏上可从展开侧栏进入设置并切换主题", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await page.getByRole("button", { name: "展开侧栏" }).click();
  await page.getByRole("link", { name: "设置", exact: true }).click();
  await page.getByRole("button", { name: "收起侧栏" }).click();
  await page.getByText("深色", { exact: true }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  await page.setViewportSize({ width: 320, height: 700 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  await page.getByRole("button", { name: "配置模型" }).click();
  await expect(page.getByRole("textbox", { name: "模型名称" })).toBeVisible();
});

test("重新载入时恢复侧栏偏好，页面脚本加载前已应用深色主题", async ({ page }) => {
  await page.goto("/settings");
  await page.getByRole("button", { name: "展开侧栏" }).click();
  await page.getByText("深色", { exact: true }).click();
  await page.reload();
  await expect(page.getByRole("button", { name: "收起侧栏" })).toBeVisible();
  await expect(page.getByRole("radio", { name: "深色" })).toBeChecked();

  await page.route(/\/src\/main\.tsx(?:\?.*)?$/, (route) => route.abort());
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect(page.locator("html")).toHaveCSS("color-scheme", "dark");
  await expect(page.getByRole("heading", { name: "设置" })).toHaveCount(0);
});
