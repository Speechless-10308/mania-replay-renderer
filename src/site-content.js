import "./site-content.css";

const pagesHome = new URL(
  "https://speechless-10308.github.io/mania-replay-renderer/",
);
const visitorIdentityKey = "mania-replay-visitor-identity";

export function setupSiteDocs(dialog) {
  const title = dialog.querySelector("h2");
  const body = dialog.querySelector(".docs-body");
  for (const trigger of document.querySelectorAll("[data-open-doc]")) {
    trigger.addEventListener("click", (event) => {
      if (trigger instanceof HTMLAnchorElement) {
        if (
          event.button !== 0 ||
          event.ctrlKey ||
          event.metaKey ||
          event.shiftKey ||
          event.altKey ||
          typeof dialog.showModal !== "function"
        )
          return;
        event.preventDefault();
      }
      title.textContent = trigger.textContent.trim();
      for (const article of body.children)
        article.hidden = article.id !== `doc-${trigger.dataset.openDoc}`;
      dialog.showModal();
      body.scrollTop = 0;
    });
  }
}

export async function loadRepositoryStars(link, badge) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5000);
  try {
    const repo = new URL(link.href).pathname;
    const response = await fetch(`https://api.github.com/repos${repo}`, {
      cache: "no-cache",
      credentials: "omit",
      referrerPolicy: "no-referrer",
      signal: controller.signal,
    });
    if (!response.ok) return;
    const { stargazers_count: stars } = await response.json();
    if (!Number.isSafeInteger(stars) || stars < 0) return;
    const count = new Intl.NumberFormat("zh-CN").format(stars);
    badge.textContent = `★ ${count}`;
    badge.setAttribute("aria-label", `${count} 颗星`);
    badge.hidden = false;
  } catch {
    // The repository link remains available if the public API is unreachable.
  } finally {
    clearTimeout(timeout);
  }
}

export async function loadVisitorCount(output) {
  if (
    location.origin !== pagesHome.origin ||
    ![pagesHome.pathname, `${pagesHome.pathname}index.html`].includes(
      location.pathname,
    )
  )
    return;
  output.value = "加载中";
  const headers = { "x-bsz-referer": pagesHome.href };
  try {
    const identity = localStorage.getItem(visitorIdentityKey);
    if (identity) headers.Authorization = `Bearer ${identity}`;
  } catch {
    // The service can still estimate visitors without browser storage.
  }
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 7000);
  try {
    const response = await fetch("https://bsz.iirose.cn/api", {
      method: "POST",
      headers,
      credentials: "omit",
      // Busuanzi needs the referring origin to expose its response to the browser.
      referrerPolicy: "strict-origin",
      signal: controller.signal,
    });
    if (!response.ok) throw new Error();
    const { success, data } = await response.json();
    const visitors = data?.page_uv;
    if (!success || !Number.isSafeInteger(visitors) || visitors < 0)
      throw new Error();
    output.value = new Intl.NumberFormat("zh-CN").format(visitors);
    const identity = response.headers.get("Set-Bsz-Identity");
    try {
      if (identity) localStorage.setItem(visitorIdentityKey, identity);
    } catch {
      // Keep displaying the received count if storage is blocked.
    }
  } catch {
    output.value = "暂不可用";
  } finally {
    clearTimeout(timeout);
  }
}
