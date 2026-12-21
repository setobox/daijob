import { fileURLToPath } from "node:url";
import { expect, test, type Page } from "@playwright/test";
import { resumePdf, sampleLines } from "./import-fixture.ts";

const screens = new URL("../../../test-results/screens/imports/", import.meta.url);
function site(name: "DAIJOB_E2E_URL" | "DAIJOB_E2E_IMPORTS_URL", path: string) {
  const base = process.env[name];
  if (!base) throw new Error("缺少导入服务地址");
  return new URL(path, base).href;
}

async function ready(page: Page, title: string) {
  await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();
  await expect(page.getByRole("complementary").getByRole("status")).toContainText("已连接");
  await page.evaluate(() => document.fonts.ready);
}

for (const mode of ["light", "dark"] satisfies ("light" | "dark")[]) {
  for (const size of [
    { width: 1440, height: 900 },
    { width: 1280, height: 800 },
    { width: 375, height: 812 },
  ]) {
    test(`旧简历导入 · ${size.width} · ${mode}`, async ({ page }) => {
      await page.setViewportSize(size);
      await page.emulateMedia({ colorScheme: mode, reducedMotion: "reduce" });
      const screenshot = async (name: string) => {
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(size.width);
        await page.screenshot({
          path: fileURLToPath(new URL(`${name}-${size.width}x${size.height}-${mode}.png`, screens)),
        });
      };
      await page.goto(site("DAIJOB_E2E_IMPORTS_URL", "/jobs"));
      await ready(page, "岗位");
      const label = `Field Notes ${mode}-${size.width}`;
      const bytes = resumePdf(sampleLines.map((line) => line.replace("Field Notes:", `${label}:`)));
      await page.evaluate(() => {
        const transfer = new DataTransfer();
        transfer.items.add(new File(["应用开发经历"], "临时资料.txt", { type: "text/plain" }));
        document
          .querySelector("main")
          ?.dispatchEvent(
            new DragEvent("dragenter", { bubbles: true, cancelable: true, dataTransfer: transfer }),
          );
      });
      await expect(page.getByText("松开以导入")).toBeVisible();
      await screenshot("global-drop");
      await page.evaluate(() => window.dispatchEvent(new DragEvent("dragleave")));
      await expect(page.getByText("松开以导入")).toBeHidden();

      await page.keyboard.press("Control+k");
      await page.getByRole("combobox").fill("导入旧简历");
      await page.getByRole("option", { name: "导入旧简历" }).click();
      const dialog = page.getByRole("dialog", { name: "导入旧简历" });
      await dialog.locator('input[type="file"]').setInputFiles({
        name: "职业记录.pdf",
        mimeType: "application/pdf",
        buffer: bytes,
      });
      await expect(dialog.getByText("职业记录.pdf")).toBeVisible();
      await screenshot("import-dialog");
      await dialog.getByRole("button", { name: "开始识别" }).click();
      await expect(dialog.locator('[aria-current="step"]')).toHaveText(/识别经历|关联原文/);
      await screenshot("import-progress");
      await dialog.getByRole("button", { name: "转到后台" }).click();
      await expect(page.getByRole("button", { name: /正在导入简历|查看导入结果/ })).toBeVisible();
      await expect(page.getByText("识别出 3 条记录，等待核对")).toBeVisible();
      await page.getByRole("button", { name: "去核对", exact: true }).click();
      await expect(page).toHaveURL(/\/facts\/import\//);
      await ready(page, "核对导入内容");
      await expect(page.getByText("可能与已有「Role · Organization」重复")).toBeVisible();
      await expect(page.getByText("待核对 3 · 已接受 0 · 已拒绝 0")).toBeVisible();
      await expect(page.getByRole("region", { name: "来源原文" }).locator("mark")).toHaveText(
        "Built a reusable component library for two product teams.",
      );
      await screenshot("import-review");
      await page.getByText("查看差异和合并结果").click();
      const merged = page.getByRole("heading", { name: "合并后", exact: true });
      await expect(merged).toBeVisible();
      await expect(merged.locator("..")).toContainText("维护内部数据看板");
      await expect(merged.locator("..")).toContainText("为两个产品团队搭建了可复用的组件库");
      if (size.width === 375) await merged.scrollIntoViewIfNeeded();
      await screenshot("import-review-diff");
      await page.getByText("收起差异").click();

      await page.getByRole("button", { name: "合并", exact: true }).click();
      await page.keyboard.press("j");
      await page.keyboard.press("a");
      await expect(page.getByRole("region", { name: "来源原文" }).locator("mark")).toHaveText(
        `${label}: built an offline-first documentation portal.`,
      );
      await page.keyboard.press("j");
      await page.keyboard.press("r");
      await expect(page.getByText("待核对 0 · 已接受 2 · 已拒绝 1")).toBeVisible();
      await screenshot("import-review-states");
      await page.getByRole("button", { name: "确认入库（2）" }).click();
      await expect(page).toHaveURL(/\/facts$/);
      await expect(page.getByRole("heading", { name: label, exact: true })).toBeVisible();
      await expect(page.locator("[data-imported=true]")).toHaveCount(2);

      await page.goto(site("DAIJOB_E2E_URL", "/facts"));
      await ready(page, "事实库");
      await page.evaluate(() => {
        const clipboard = new DataTransfer();
        clipboard.setData("text/plain", "档案 C｜岗位名称\n开发内部工作台和组件库。");
        document.body.dispatchEvent(
          new ClipboardEvent("paste", {
            bubbles: true,
            cancelable: true,
            clipboardData: clipboard,
          }),
        );
      });
      await expect(dialog.getByRole("textbox", { name: "旧简历原文" })).toHaveValue(/档案 C/);
      await dialog.getByRole("button", { name: "开始识别" }).click();
      await expect(dialog.getByText("尚未配置模型")).toBeVisible();
      await expect(dialog.getByRole("link", { name: "配置模型" })).toBeVisible();
      await screenshot("provider-required");
      await dialog.getByRole("link", { name: "手动整理" }).click();
      await expect(page.getByRole("heading", { name: "手动整理", exact: true })).toBeVisible();
      await expect(page.getByText("开发内部工作台和组件库。", { exact: false })).toBeVisible();
      await expect(page.getByRole("textbox", { name: "公司名称" })).toBeVisible();
    });
  }
}
