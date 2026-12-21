import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";
const dir = new URL("../../../test-results/screens/design/", import.meta.url);
test.use({ baseURL: process.env.DAIJOB_E2E_URL });

function contrast(foreground: string, background: string) {
  function luminance(color: string) {
    const [r = 0, g = 0, b = 0] = (color.match(/\d+/g) ?? []).map((part) => {
      const channel = Number(part) / 255;
      return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  }
  const a = luminance(foreground);
  const b = luminance(background);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

for (const width of [1440, 1280]) {
  for (const mode of ["light", "dark"] as const) {
    test(`设计规范与命令面板 · ${width} · ${mode}`, async ({ page }) => {
      const height = width === 1440 ? 900 : 800;
      const capture = async (name: string, fullPage = false) => {
        await page.screenshot({
          path: fileURLToPath(new URL(`${name}-${width}x${height}-${mode}.png`, dir)),
          fullPage,
          animations: "disabled",
        });
      };
      await page.setViewportSize({ width, height });
      await page.emulateMedia({ colorScheme: mode });
      await page.goto("/__design");
      await expect(page.getByRole("heading", { name: "设计系统" })).toBeVisible();
      await expect(page.locator("html")).toHaveAttribute("data-theme", mode);
      await expect(page.getByRole("complementary").getByRole("status")).toContainText("已连接");
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
      await page.evaluate(() => document.fonts.ready);
      const busy = page.getByRole("button", { name: "加载", exact: true });
      await expect(busy.getByRole("status")).toBeVisible();
      await expect(busy).toHaveCSS("opacity", "1");
      await expect(busy).toHaveCSS(
        "background-color",
        await page
          .getByRole("button", { name: "默认", exact: true })
          .evaluate((button) => getComputedStyle(button).backgroundColor),
      );
      await capture("design", true);
      if (width === 1440) {
        const card = page.locator("section").filter({
          has: page.getByRole("heading", { name: "按钮", exact: true }),
          hasNot: page.getByRole("heading", { name: "状态与标记", exact: true }),
        });
        await card.screenshot({
          path: fileURLToPath(new URL(`loading-1440x900-${mode}.png`, dir)),
          animations: "disabled",
        });
      }
      if (mode === "dark") {
        for (const label of ["草稿", "已选", "已同步", "待核对", "失败", "提示"]) {
          const colors = await page.getByText(label, { exact: true }).evaluateAll((badges) =>
            badges.map((badge) => {
              const style = getComputedStyle(badge);
              return { foreground: style.color, background: style.backgroundColor };
            }),
          );
          expect(colors).toHaveLength(2);
          for (const { foreground, background } of colors) {
            expect(contrast(foreground, background), label).toBeGreaterThanOrEqual(4.5);
          }
        }
      }
      await page.keyboard.press("Control+k");
      const search = page.getByRole("dialog").getByRole("combobox");
      await expect(search).toBeFocused();
      await expect(search).toHaveCSS("outline-style", "none");
      await expect(search).toHaveCSS("border-top-width", "0px");
      await expect(search).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
      await capture("commands");
      await search.fill("sjk");
      await expect(page.getByRole("option")).toHaveCount(1);
      await page.keyboard.press("Escape");
      if (width === 1440) {
        const trigger = page.getByRole("button", { name: "危险确认" });
        await trigger.focus();
        await page.keyboard.press("Enter");
        const alert = page.getByRole("alertdialog");
        await expect(alert.getByRole("button", { name: "取消" })).toBeFocused();
        await expect(alert.getByRole("button", { name: "移除标签" })).toHaveCSS(
          "color",
          "rgb(255, 255, 255)",
        );
        await capture("alert-dialog");
        await page.keyboard.press("Escape");
        await expect(trigger).toBeFocused();
      }
      if (width === 1440 && mode === "light") {
        const select = page.getByRole("combobox", { name: "目标岗位" });
        await select.evaluate((element) => element.scrollIntoView({ block: "center" }));
        const triggerBox = await select.boundingBox();
        await select.focus();
        await page.keyboard.press("ArrowDown");
        const list = page.getByRole("listbox");
        await expect(list).toBeVisible();
        const menuBox = await list.boundingBox();
        expect(menuBox?.width ?? 0).toBeGreaterThanOrEqual(triggerBox?.width ?? Infinity);
        expect(menuBox?.width ?? Infinity).toBeLessThanOrEqual(360);
        const longOption = list.getByRole("option", { name: /^已投递的岗位/ });
        const longLabel = longOption.locator("span[title]");
        await expect(longLabel).toHaveAttribute("title", /需要补充项目经历和最近的工作成果/);
        await expect(longLabel).toHaveCSS("text-overflow", "ellipsis");
        expect(await longLabel.evaluate((label) => label.scrollWidth > label.clientWidth)).toBe(
          true,
        );
        await capture("select");
        await page.keyboard.press("End");
        await expect(longOption).toBeFocused();
        await capture("select-long");
        await page.keyboard.press("Enter");
        await expect(select).toBeFocused();
        await expect(select).toContainText("需要补充项目经历和最近的工作成果");
        await page.keyboard.press("ArrowDown");
        await expect(list).toBeVisible();
        await page.keyboard.press("Escape");
        await expect(select).toBeFocused();
        const trigger = page.getByRole("button", { name: "打开对话框" });
        await trigger.focus();
        await page.keyboard.press("Enter");
        const dialog = page.getByRole("dialog", { name: "编辑标签" });
        const label = dialog.getByRole("textbox", { name: "标签名称" });
        await expect(label).toBeFocused();
        await expect(dialog.getByRole("button").allTextContents()).resolves.toEqual([
          "",
          "取消",
          "保存",
        ]);
        await capture("dialog");
        await page.keyboard.press("Shift+Tab");
        const close = dialog.getByRole("button", { name: "关闭对话框" });
        await expect(close).toBeFocused();
        await expect(close).toHaveCSS("outline-width", "2px");
        await expect(close).toHaveCSS("outline-offset", "2px");
        await label.fill("取消的内容");
        await dialog.getByRole("button", { name: "取消" }).click();
        await expect(trigger).toBeFocused();
        const tags = page.getByRole("textbox", { name: "技能标签" });
        await tags.evaluate((el) => el.scrollIntoView({ block: "center" }));
        await tags.focus();
        await expect(
          page.getByRole("button", { name: /^移除(交互设计|设计系统|用户研究|Figma|原型设计)$/ }),
        ).toHaveCount(5);
        await capture("tags");
        await trigger.click();
        await expect(label).toHaveValue("设计系统");
        await label.fill("组件库");
        await dialog.getByRole("button", { name: "保存" }).click();
        await expect(dialog).toBeHidden();
        await expect(page.getByText("已保存标签")).toBeVisible();
        await trigger.click();
        await expect(label).toHaveValue("组件库");
        await page.keyboard.press("Escape");
      }
    });
  }
}

test("命令面板切换主题、打开助手和导入对话框，最近使用优先显示", async ({ page }) => {
  await page.goto("/");
  const trigger = page.getByRole("button", { name: "命令面板" });
  await trigger.click();
  await page.getByRole("option", { name: "深色主题" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect(trigger).toBeFocused();
  await trigger.click();
  await expect(page.getByRole("option").first()).toHaveText("深色主题");
  await page.getByRole("option", { name: /打开 AI 助手/ }).click();
  await expect(page.getByRole("dialog", { name: "AI 助手" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(trigger).toBeFocused();
  await trigger.click();
  await page.getByRole("option", { name: "导入旧简历" }).click();
  await expect(page.getByRole("dialog", { name: "导入旧简历" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(trigger).toBeFocused();
});
