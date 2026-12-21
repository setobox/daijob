const dialog = document.querySelector("dialog");
const searchField = dialog.querySelector("input");
const results = document.querySelector("#results");
const menu = document.querySelector("#menu");
const chapters = document.querySelector("#chapters");

function displayMenu(expanded) {
  menu.setAttribute("aria-expanded", String(expanded));
  chapters.classList.toggle("open", expanded);
}
menu.onclick = () => displayMenu(!chapters.classList.contains("open"));
document.addEventListener("click", (event) => {
  if (!chapters.contains(event.target) && event.target !== menu) displayMenu(false);
});
document.querySelector("#theme").onclick = () =>
  applyTheme(document.documentElement.dataset.theme === "dark" ? "light" : "dark");

function search() {
  results.replaceChildren();
  const query = searchField.value.trim().toLowerCase();
  const matches = articles.filter(({ label, text, href }) =>
    query ? (label + " " + text).toLowerCase().includes(query) : !href.includes("#"),
  );
  if (!matches.length) {
    results.textContent = "没有相关内容，试试「岗位」「备份」或「PDF」。";
  }
  for (const { label, href, text } of matches) {
    const link = document.createElement("a");
    link.href = href;
    link.textContent = label;
    link.onclick = () => dialog.close();
    if (query && text) {
      const detail = document.createElement("small");
      const start = Math.max(0, text.toLowerCase().indexOf(query) - 20);
      detail.textContent = (start ? "…" : "") + text.slice(start, start + 62);
      link.append(detail);
    }
    results.append(link);
  }
}
function openSearch() {
  displayMenu(false);
  searchField.value = "";
  search();
  dialog.showModal();
  searchField.focus();
}
document.querySelector("#search").onclick = openSearch;
document.querySelector("#close").onclick = () => dialog.close();
searchField.oninput = search;
document.addEventListener("keydown", (event) => {
  if (event.isComposing || event.keyCode === 229) return;
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
    event.preventDefault();
    if (!dialog.open) openSearch();
  } else if (event.key === "Escape" && chapters.classList.contains("open")) {
    displayMenu(false);
    menu.focus();
  } else if (dialog.open) {
    const links = Array.from(results.querySelectorAll("a"));
    const index = links.indexOf(document.activeElement);
    if (event.key === "Enter" && document.activeElement === searchField) links[0]?.click();
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      (links[index + (event.key === "ArrowDown" ? 1 : -1)] ?? searchField).focus();
    }
  }
});

for (const block of document.querySelectorAll("pre")) {
  const copy = document.createElement("button");
  copy.textContent = "复制";
  copy.onclick = async () => {
    try {
      await navigator.clipboard.writeText(block.querySelector("code").textContent);
      copy.textContent = "已复制";
    } catch {
      copy.textContent = "请手动复制";
    }
    setTimeout(() => {
      copy.textContent = "复制";
    }, 1800);
  };
  block.prepend(copy);
}

const headings = Array.from(document.querySelectorAll("h2"));
const toc = document.querySelectorAll("aside a");
function markSection() {
  const target = document.querySelector("h2:target");
  const index =
    target &&
    target.getBoundingClientRect().top >= 80 &&
    target.getBoundingClientRect().top < innerHeight
      ? headings.indexOf(target)
      : headings.findLastIndex((heading) => heading.getBoundingClientRect().top <= 125);
  toc.forEach((link, i) => link.classList.toggle("active", i === Math.max(0, index)));
}
markSection();
window.addEventListener("scroll", markSection, { passive: true });
window.addEventListener("hashchange", markSection);
