import { fileURLToPath } from "node:url";
import { FactEntrySchema } from "@daijob/core/schema";
import { expect, test, type Page } from "@playwright/test";

const screens = new URL("../../../test-results/screens/facts/", import.meta.url);
const searchName = "搜索工作、项目或技能";
const firstTitle = "当前岗位 · 任职单位";
const evidence = "负责工作台的日常维护，跟进使用反馈。";

function url(variable: "DAIJOB_E2E_URL" | "DAIJOB_E2E_FACTS_URL") {
  const base = process.env[variable];
  if (!base) throw new Error("找不到本地服务");
  return new URL("/facts", base).href;
}

async function ready(page: Page) {
  await expect(page.getByRole("heading", { level: 1, name: "事实库" })).toBeVisible();
  await expect(page.getByRole("complementary").getByRole("status")).toContainText("已连接");
  await page.evaluate(() => document.fonts.ready);
}

for (const mode of ["light", "dark"] satisfies ("light" | "dark")[]) {
  for (const size of [
    { width: 1440, height: 900 },
    { width: 1280, height: 800 },
  ]) {
    test(`事实库各状态 · ${size.width} · ${mode}`, async ({ page }) => {
      await page.setViewportSize(size);
      await page.emulateMedia({ colorScheme: mode, reducedMotion: "reduce" });
      const capture = (name: string) =>
        page.screenshot({
          path: fileURLToPath(new URL(`${name}-${size.width}x${size.height}-${mode}.png`, screens)),
          animations: "disabled",
        });
      await page.goto(url("DAIJOB_E2E_FACTS_URL"));
      await ready(page);
      await expect(page.locator("html")).toHaveAttribute("data-theme", mode);
      const work = page.getByRole("region", { name: /^工作经历/ });
      const edit = work.getByRole("button", { name: `编辑 ${firstTitle}` });
      const first = work.getByRole("article").filter({
        has: page.getByRole("heading", { name: firstTitle, exact: true }),
      });
      const source = first.getByRole("button", { name: "查看来源原文" });
      await expect(edit).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(size.width);
      await expect(page.getByRole("searchbox", { name: searchName })).toHaveCSS("width", "280px");
      await expect(source).toBeHidden();
      await capture("list");
      if (size.width === 1440) {
        const date = first.getByText("2021.03 – 至今", { exact: true });
        const restingPosition = await date.boundingBox();
        await edit.hover();
        await expect(source).toBeVisible();
        await expect.poll(() => date.boundingBox()).toEqual(restingPosition);
        await first.getByRole("button", { name: "归档条目" }).hover();
        await expect(page.getByRole("tooltip", { name: "归档条目" })).toBeVisible();
        await capture("row-hover");
        await page.mouse.move(70, 20);
        await expect(source).toBeHidden();
        await edit.focus();
        await page.keyboard.press("Tab");
        await expect(source).toBeFocused();
        await page.keyboard.press("Escape");
        const directory = page.getByRole("navigation", { name: "事实分组" });
        await directory.getByRole("button", { name: /工作经历/ }).click();
        await expect(directory.getByRole("button", { name: /工作经历/ })).toHaveAttribute(
          "aria-current",
          "location",
        );
        await expect.poll(async () => (await work.boundingBox())?.y).toBeLessThan(110);
        await edit.click();
        await expect(work.getByRole("textbox", { name: "公司名称" })).toBeFocused();
        await expect(work.getByRole("textbox", { name: "职位名称" })).toHaveValue("当前岗位");
        let release = () => {};
        const hold = new Promise<void>((resolve) => {
          release = resolve;
        });
        await page.route("**/api/profile/facts/first-employment", async (route) => {
          if (route.request().method() !== "PATCH") return route.continue();
          const response = await route.fetch();
          await hold;
          await route.fulfill({ response });
        });
        const industry = work.getByRole("textbox", { name: "所属行业" });
        try {
          await industry.fill("企业软件");
          await expect(first.getByRole("status").filter({ hasText: "保存中…" })).toBeVisible();
          await capture("inline-edit");
        } finally {
          release();
        }
        await expect(first.getByRole("status").filter({ hasText: "已保存" })).toBeVisible();
        await capture("saved");
        await industry.press("Control+z");
        await expect(industry).toHaveValue("");
        await expect(first.getByRole("status").filter({ hasText: "已保存" })).toBeVisible();
        await page.keyboard.press("Escape");
        await expect(edit).toBeFocused();
        await source.hover();
        const popover = page.getByRole("dialog", { name: "来源片段" });
        await expect(popover).toContainText("文件导入");
        await expect(popover).toContainText(evidence);
        await capture("source-popover");
        await source.click();
        const sheet = page.getByRole("dialog", { name: "来源原文" });
        await expect(sheet).toContainText("职业记录.txt");
        await expect(sheet.locator("mark")).toHaveText(evidence);
        await expect(sheet).toContainText("原属单位");
        await capture("source-sheet");
        await page.keyboard.press("Escape");
        await expect(sheet).toBeHidden();
        await expect(source).toBeFocused();
        await page.keyboard.press("/");
        const search = page.getByRole("searchbox", { name: searchName });
        await expect(search).toBeFocused();
        await search.fill("工作台");
        await expect(page.getByText("找到 2 条记录")).toBeVisible();
        await expect(page.locator("mark").first()).toHaveText("工作台");
        await page.evaluate(() => window.scrollTo(0, 0));
        await capture("search");
        await search.fill("这里找不到匹配");
        await expect(page.getByRole("heading", { name: "没有匹配的记录" })).toBeVisible();
        await page.goto(url("DAIJOB_E2E_URL"));
        await ready(page);
        await expect(page.getByRole("heading", { name: "还没有录入经历" })).toBeVisible();
        await expect(page.getByRole("button", { name: "手动新建" })).toBeEnabled();
        await capture("empty");
      }
    });
  }
}

test("新建、保存、撤销重做及归档恢复走真实资料库", async ({ page }) => {
  await page.goto(url("DAIJOB_E2E_FACTS_URL"));
  const write = (suffix: string, method: string) =>
    page.waitForResponse(
      (response) => response.url().endsWith(suffix) && response.request().method() === method,
    );
  await page.getByRole("button", { name: "新建", exact: true }).click();
  await page.getByRole("menuitem", { name: "资格证书" }).click();
  const name = page.getByRole("textbox", { name: "证书名称" });
  await expect(name).toBeFocused();
  let result = write("/api/profile/facts", "POST");
  await name.fill("无障碍实践证书");
  const created = await result;
  expect(created.status()).toBe(201);
  const factId = FactEntrySchema.parse(await created.json()).fact.id;
  const path = `/api/profile/facts/${factId}`;
  const card = page.getByRole("article").filter({ has: name });
  await expect(card.getByText("已保存")).toBeVisible();
  result = write(path, "PATCH");
  await name.fill("Web 无障碍实践证书");
  expect((await result).status()).toBe(200);
  result = write(`${path}/undo`, "POST");
  await name.press("Control+z");
  expect((await result).status()).toBe(200);
  await expect(name).toHaveValue("无障碍实践证书");
  result = write(`${path}/undo`, "POST");
  await name.press("Control+Shift+z");
  expect((await result).status()).toBe(200);
  await expect(name).toHaveValue("Web 无障碍实践证书");
  await card.getByRole("button", { name: "归档条目" }).click();
  await expect(page.getByText("已归档条目")).toBeVisible();
  await page.getByRole("button", { name: "撤销", exact: true }).click();
  await expect(page.getByRole("button", { name: "编辑 Web 无障碍实践证书" })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("button", { name: "编辑 Web 无障碍实践证书" })).toBeVisible();
});

test("在无结果页仍可新建技能，技能名称里的标点会随输入一起保存", async ({ page }) => {
  await page.goto(url("DAIJOB_E2E_FACTS_URL"));
  await page.getByRole("searchbox", { name: searchName }).fill("无匹配记录的关键词");
  await expect(page.getByRole("heading", { name: "没有匹配的记录" })).toBeVisible();
  await page.getByRole("button", { name: "新建", exact: true }).click();
  await page.getByRole("menuitem", { name: "专业技能" }).click();
  const skill = page.getByRole("textbox", { name: "技能名称" });
  await expect(skill).toBeFocused();
  const saved = page.waitForResponse(
    (response) =>
      response.url().endsWith("/api/profile/facts") && response.request().method() === "POST",
  );
  await skill.fill("HTML, CSS");
  expect((await saved).status()).toBe(201);
  await page.getByRole("button", { name: "完成编辑" }).click();
  await expect(page.getByRole("button", { name: "编辑 HTML, CSS" })).toBeVisible();
});

test("基本信息整组进入编辑，各字段独立保存，Esc 恢复两列浏览", async ({ page }) => {
  await page.goto(url("DAIJOB_E2E_FACTS_URL"));
  const personal = page.getByRole("region", { name: /^基本信息/ });
  const edit = personal.getByRole("button", { name: "编辑基本信息（所在地）" });
  await edit.press("Enter");
  const location = personal.getByRole("textbox", { name: "所在地" });
  await expect(location).toBeFocused();
  await expect(personal.getByRole("textbox", { name: "姓名" })).toHaveValue("档案 A");
  await location.fill("苏州");
  await expect(personal.getByText("已保存")).toBeVisible();
  await location.press("Control+z");
  await expect(location).toHaveValue("杭州");
  await expect(personal.getByText("已保存")).toBeVisible();
  await location.press("Escape");
  await expect(edit).toBeFocused();
  await expect(location).toBeHidden();
});

test("组内添加直接打开编辑，年月统一为点分格式并支持至今与实习开关", async ({ page }) => {
  await page.goto(url("DAIJOB_E2E_FACTS_URL"));
  const work = page.getByRole("region", { name: /^工作经历/ });
  await work.getByRole("button", { name: "添加工作经历" }).click();
  const company = work.getByRole("textbox", { name: "公司名称" });
  await expect(company).toBeFocused();
  const start = work.getByRole("textbox", { name: "开始年月" });
  const end = work.getByRole("textbox", { name: "结束年月" });
  const current = work.getByRole("checkbox", { name: "至今" });
  for (const value of ["2021-03", "2021.03", "202103"]) {
    await start.fill(value);
    await expect(start).toHaveValue("2021.03");
  }
  await end.fill("202205");
  await expect(end).toHaveValue("2022.05");
  await current.check();
  await expect(end).toBeDisabled();
  await expect(end).toHaveValue("");
  const internship = work.getByRole("switch", { name: "实习经历" });
  await internship.click();
  await expect(internship).toBeChecked();
  const kind = work.getByRole("button", { name: "添加工作内容" });
  await kind.click();
  const attribution = work.getByRole("combobox", { name: "工作内容第 1 条贡献归属" });
  await expect(attribution).toHaveText("贡献归属");
  await attribution.click();
  await expect(page.getByRole("option", { name: "团队成果" })).toBeVisible();
  await page.getByRole("option", { name: "本人贡献" }).click();
  await expect(attribution).toHaveText("本人贡献");
  await work.getByRole("textbox", { name: "工作内容第 1 条" }).fill("维护发布流水线。");
  const saved = page.waitForResponse(
    (response) =>
      response.url().endsWith("/api/profile/facts") && response.request().method() === "POST",
  );
  await company.fill("所属单位");
  const entry = FactEntrySchema.parse(await (await saved).json());
  expect(entry.fact.content).toMatchObject({
    employer: "所属单位",
    internship: true,
    period: { start: "2021-03", current: true },
    responsibilities: [{ text: "维护发布流水线。", attribution: "personal" }],
  });
});
test("窄屏切换分组和编辑经历时，正文保持在视口内", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto(url("DAIJOB_E2E_FACTS_URL"));
  const groups = page.getByRole("combobox", { name: "跳转到分组" });
  await expect(groups).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(375);
  await groups.selectOption("employment");
  await page.getByRole("button", { name: "添加工作经历" }).click();
  await expect(page.getByRole("textbox", { name: "公司名称" })).toBeFocused();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(375);
});
