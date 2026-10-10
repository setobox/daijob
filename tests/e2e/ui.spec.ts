import { expect, test } from "@playwright/test";

test("标签输入支持输入法、粘贴、去重、删除与保存前提交", async ({ page, request }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "新建资料", exact: true }).click();
  await expect(page.locator(".panel-tabs")).toHaveCount(0);
  await page.getByLabel("标题", { exact: true }).fill("标签交互验收");
  const input = page.getByLabel("标签", { exact: true });
  await input.fill("Vue");
  await input.press("Enter");
  await expect(page.getByRole("button", { name: "删除标签 Vue", exact: true })).toBeVisible();
  await input.evaluate((element) => {
    const clipboardData = new DataTransfer();
    clipboardData.setData("text", " Node.js、Vue， 小程序 ");
    element.dispatchEvent(
      new ClipboardEvent("paste", { clipboardData, bubbles: true, cancelable: true }),
    );
  });
  await expect(page.locator(".ui-tags-input-item")).toHaveCount(3);
  await page.getByRole("button", { name: "删除标签 Node.js", exact: true }).click();
  await input.dispatchEvent("compositionstart");
  await input.fill("中文输入");
  await input.press("Enter");
  await expect(page.getByRole("button", { name: "删除标签 中文输入", exact: true })).toHaveCount(0);
  await input.dispatchEvent("compositionend");
  await input.press("Enter");
  await expect(page.getByRole("button", { name: "删除标签 中文输入", exact: true })).toBeVisible();
  await input.fill("TypeScript");
  await page.getByRole("button", { name: "保存版本", exact: true }).click();
  await expect(page.getByText("所有修改已保存")).toBeVisible();
  const entries = (await (await request.get("/api/entries")).json()) as {
    revision: { content: { title: string; tags: string[] } };
  }[];
  expect(
    entries.find((entry) => entry.revision.content.title === "标签交互验收")?.revision.content.tags,
  ).toEqual(["Vue", "小程序", "中文输入", "TypeScript"]);
  await input.evaluate((element) => {
    const clipboardData = new DataTransfer();
    clipboardData.setData(
      "text",
      Array.from({ length: 42 }, (_, index) => `标签${index}`).join("、"),
    );
    element.dispatchEvent(
      new ClipboardEvent("paste", { clipboardData, bubbles: true, cancelable: true }),
    );
  });
  await expect(page.locator(".ui-tags-input-item")).toHaveCount(40);
  await expect(page.getByRole("alert")).toContainText("40");
  await input.fill("x".repeat(85));
  await expect(input).toHaveValue("x".repeat(80));
});

test("助手运行时不能更换改写目标", async ({ page }) => {
  // Keep an in-flight response deterministic without sending requests to a real model.
  const session = {
    id: "ui-running-session",
    title: "运行中的对话",
    updatedAt: new Date().toISOString(),
    messages: [
      {
        id: "message",
        role: "assistant",
        status: "running",
        taskId: "ui-running-task",
        text: "处理中",
        sources: [],
        proposalIds: [],
      },
    ],
  };
  await page.route("**/api/agent/sessions", (route) => route.fulfill({ json: [session] }));
  await page.route("**/api/agent/sessions/ui-running-session", (route) =>
    route.fulfill({ json: session }),
  );
  await page.route("**/api/tasks/ui-running-task", (route) =>
    route.fulfill({ json: { id: "ui-running-task", status: "running", message: "处理中" } }),
  );
  await page.goto("/agent");
  await page.getByRole("button", { name: /运行中的对话/ }).click();
  await expect(page.getByRole("combobox", { name: "改写目标（可选）" })).toBeDisabled();
  await expect(page.getByRole("button", { name: "展开选项", exact: true })).toBeDisabled();
  await expect(page.getByRole("button", { name: "取消", exact: true })).toBeEnabled();
});

test("下拉支持键盘、长选项、弹窗内选择与焦点恢复", async ({ page, request }) => {
  const title = "长选项资料：" + "前端与全栈项目经验".repeat(10);
  await request.post("/api/entries", { data: { kind: "project", title, body: "脱敏测试项目。" } });
  await page.goto("/");
  await page.getByRole("button", { name: "新建资料", exact: true }).click();
  const category = page.getByRole("combobox", { name: "分类", exact: true });
  await category.click();
  await expect(page.getByRole("option", { name: "项目经历", exact: true })).toBeVisible();
  await expect(page.getByRole("option", { name: "项目经历", exact: true })).toBeFocused();
  await page.keyboard.press("Home");
  await expect(page.getByRole("option", { name: "基本信息", exact: true })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(category).toContainText("基本信息");
  await expect(category).toBeFocused();
  await category.click();
  await page.keyboard.press("Escape");
  await expect(category).toBeFocused();
  await page.goto("/resumes");
  await page.getByRole("button", { name: "新建简历", exact: true }).click();
  const picker = page.getByRole("combobox", { name: "选择资料", exact: true });
  await picker.fill("长选项资料");
  const option = page.getByRole("option", { name: new RegExp("长选项资料") });
  await expect(option).toBeVisible();
  const box = await option.boundingBox();
  expect(box!.x + box!.width).toBeLessThanOrEqual(page.viewportSize()!.width - 8);
  await option.click();
  await expect(picker).toHaveValue(`项目经历 · ${title}`);
  await page.getByRole("button", { name: "新经历", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("combobox", { name: "分类", exact: true }).click();
  await page.getByRole("option", { name: "工作经历", exact: true }).click();
  await expect(dialog.getByRole("combobox", { name: "分类", exact: true })).toContainText(
    "工作经历",
  );
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole("button", { name: "新经历", exact: true })).toBeFocused();
});

test("眼睛按钮只切换归档资料可见性", async ({ page, request }) => {
  const created = await request.post("/api/entries", {
    data: { kind: "project", title: "归档过滤验收", body: "保持原版本" },
  });
  const entry = (await created.json()) as { id: string; revisionId: string };
  await request.post(`/api/entries/${entry.id}/archive`, {
    data: { archived: true, baseRevisionId: entry.revisionId },
  });
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "归档过滤验收", exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "显示归档资料", exact: true }).click();
  await expect(page.getByRole("button", { name: "隐藏归档资料", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(page.getByRole("heading", { name: "归档过滤验收", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "隐藏归档资料", exact: true }).click();
  await expect(page.getByRole("heading", { name: "归档过滤验收", exact: true })).toHaveCount(0);
  const unchanged = await (await request.get(`/api/entries/${entry.id}`)).json();
  expect(unchanged.revisionId).toBe(entry.revisionId);
  expect(unchanged.archived).toBe(true);
});

test("主题跟随系统、手动选择持久化，手机可访问关于和设置", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto("/about");
  await expect(page.locator("html")).toHaveClass(/dark/);
  await page.getByRole("button", { name: "主题", exact: true }).click();
  await page.getByRole("menuitemradio", { name: "浅色", exact: true }).click();
  await expect(page.locator("html")).not.toHaveClass(/dark/);
  await page.reload();
  await expect(page.locator("html")).not.toHaveClass(/dark/);
  await page.getByRole("button", { name: "主题", exact: true }).click();
  await page.getByRole("menuitemradio", { name: "跟随系统", exact: true }).click();
  await expect(page.locator("html")).toHaveClass(/dark/);
  await page.emulateMedia({ colorScheme: "light" });
  await expect(page.locator("html")).not.toHaveClass(/dark/);
  await expect(page.getByRole("heading", { name: "关于 daijob", exact: true })).toBeVisible();
  await expect(page.getByRole("img", { name: "daijob 的粉蓝发色少女头像" })).toBeVisible();
  expect(
    await page
      .locator(".about-avatar")
      .evaluate((image) => (image as HTMLImageElement).naturalWidth),
  ).toBe(512);
  await expect(page.getByRole("link", { name: "打开：源码仓库" })).toHaveAttribute(
    "href",
    "https://github.com/setobox/daijob",
  );
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("link", { name: "设置", exact: true }).click();
  await expect(page.getByRole("heading", { name: "设置", exact: true })).toBeVisible();
  await page.getByRole("link", { name: "关于", exact: true }).click();
  await expect(page.getByRole("heading", { name: "关于 daijob", exact: true })).toBeVisible();
});

test("全部页面在浅深主题和三种窗口下布局正常", async ({ page }, testInfo) => {
  test.setTimeout(120000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    for (const viewport of [
      { width: 1440, height: 900 },
      { width: 1280, height: 800 },
      { width: 390, height: 844 },
    ]) {
      await page.setViewportSize(viewport);
      for (const [path, title] of [
        ["/", "资料库"],
        ["/resumes", "简历"],
        ["/agent", "助手"],
        ["/settings", "设置"],
        ["/about", "关于 daijob"],
      ]) {
        await page.goto(path!);
        await expect(page.getByRole("heading", { name: title!, exact: true })).toBeVisible();
        await expect(page.locator("select:visible")).toHaveCount(0);
        await expect(
          page.getByText(/LOCAL FIRST|YOUR STORY|把每一段经历|你的全部经历/),
        ).toHaveCount(0);
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
          viewport.width,
        );
        const icon = page.locator(".nav-link .icon").first();
        expect(await icon.evaluate((element) => getComputedStyle(element).maskImage)).not.toBe(
          "none",
        );
        const slug = path === "/" ? "library" : path!.slice(1);
        await page.screenshot({
          path: testInfo.outputPath(`${slug}-${colorScheme}-${viewport.width}.png`),
          fullPage: true,
        });
      }
      await page.goto("/");
      await page.getByRole("button", { name: "新建资料", exact: true }).click();
      await page.getByRole("combobox", { name: "分类", exact: true }).click();
      await expect(page.getByRole("option", { name: "项目经历", exact: true })).toBeVisible();
      await page.screenshot({
        path: testInfo.outputPath(`editor-select-${colorScheme}-${viewport.width}.png`),
        fullPage: true,
      });
      await page.keyboard.press("Escape");
    }
  }
  expect(errors).toEqual([]);
});
