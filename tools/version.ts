const semver = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;

function parts(value: string) {
  const numbers = value.split(".").map(Number);
  if (!semver.test(value) || !numbers.every(Number.isSafeInteger)) {
    throw new Error(`版本号不合法：${value}`);
  }
  return numbers;
}

export function checkHistory(current: string, history: string) {
  parts(current);
  let previous: number[] | undefined;
  for (const [index, section] of history.split(/^## /m).slice(1).entries()) {
    const [heading = "", ...body] = section.split("\n");
    if (!body.some((line) => line.startsWith("- ") && line.trim().length > 2))
      throw new Error(`更新记录缺少条目：${heading}`);
    if (heading === "待发布" && index === 0) continue;
    const [version = "", date, ...extra] = heading.split(" · ");
    if (
      extra.length ||
      (date !== undefined &&
        (!/^\d{4}-\d{2}-\d{2}$/.test(date) ||
          !Number.isFinite(Date.parse(date)) ||
          new Date(date).toISOString().slice(0, 10) !== date))
    )
      throw new Error(`更新日期不合法：${heading}`);
    const values = parts(version);
    if (!previous && version !== current) throw new Error("更新记录与工作区版本不一致");
    if (previous) {
      const diff = previous.findIndex((part, index) => part !== values[index]);
      if (diff < 0 || Number(previous[diff]) < Number(values[diff]))
        throw new Error("更新记录必须按版本降序排列");
    }
    previous = values;
  }
  if (!previous) throw new Error("缺少当前版本的更新记录");
}

export function prepareVersion(current: string, change: string, history: string, date: string) {
  checkHistory(current, history);
  const [major = 0, minor = 0, patch = 0] = parts(current);
  const version =
    change === "major"
      ? `${major + 1}.0.0`
      : change === "minor"
        ? `${major}.${minor + 1}.0`
        : change === "patch"
          ? `${major}.${minor}.${patch + 1}`
          : "";
  if (!version) throw new Error("选择 patch、minor 或 major");
  if (!/^## 待发布$/m.test(history))
    throw new Error("请先在 CHANGELOG.md 顶部添加「## 待发布」和改动条目");
  const next = history.replace(/^## 待发布$/m, `## ${version} · ${date}`);
  checkHistory(version, next);
  return { version, history: next };
}
