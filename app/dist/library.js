const state = { store: null, revision: 0, query: "", selected: null, wereadConfigured: false };
const $ = (selector, parent = document) => parent.querySelector(selector);

async function request(url, options = {}) {
  const response = await fetch(url, { headers: { "Content-Type": "application/json", ...(options.headers || {}) }, ...options });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "请求失败");
  return data;
}

function escapeHtml(value = "") {
  return String(value).replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;" })[char]);
}

function rating(value) {
  const number = Number(value || 0);
  if (!number) return "暂无评分";
  return `${(number > 100 ? number / 10 : number).toFixed(1)}% 推荐`;
}

function showToast(message) {
  const toast = $(".toast");
  toast.textContent = message;
  toast.classList.add("show");
  clearTimeout(showToast.timer);
  showToast.timer = setTimeout(() => toast.classList.remove("show"), 2400);
}

function coverMarkup(book) {
  const cover = book.weread?.cover || book.coverUrl || "";
  if (cover) return `<img src="${escapeHtml(cover)}" alt="" />`;
  return `<div class="shelf-fallback-cover"><small>${escapeHtml(book.cover?.kicker || "阅读")}</small><strong>${escapeHtml(book.title)}</strong><span>${escapeHtml(book.author)}</span></div>`;
}

function generationCopy(book) {
  const generation = book.generation || {};
  if (generation.status === "processing" || generation.status === "queued") {
    return `<div class="book-generation"><i></i><div><strong>${escapeHtml(generation.stage || "正在准备书籍资料")}</strong><small>已等待 <span data-generation-start="${escapeHtml(generation.startedAt || "")}">0 秒</span></small></div></div>`;
  }
  if (generation.status === "failed") return `<div class="book-generation failed"><div><strong>地图生成未完成</strong><small>${escapeHtml(generation.error || "可以重新生成")}</small></div><button type="button" data-retry-book="${escapeHtml(book.id)}">重试</button></div>`;
  return "";
}

function render() {
  const books = Object.values(state.store?.books || {}).filter((book) => !state.query || `${book.title} ${book.author}`.toLowerCase().includes(state.query));
  $("#library-count").textContent = `${Object.keys(state.store?.books || {}).length} 本书`;
  $("#shelf-grid").innerHTML = books.length ? books.map((book) => {
    const busy = ["queued", "processing"].includes(book.generation?.status);
    const failed = book.generation?.status === "failed";
    return `<article class="shelf-book-card${busy ? " generating" : ""}">
      <button class="shelf-cover-button" type="button" data-open-book="${escapeHtml(book.id)}" aria-label="打开《${escapeHtml(book.title)}》" ${busy || failed ? "disabled" : ""}>${coverMarkup(book)}</button>
      <div class="shelf-book-copy">
        <div class="shelf-card-actions"><button type="button" data-edit-book="${escapeHtml(book.id)}">编辑</button><button type="button" data-delete-book="${escapeHtml(book.id)}">删除</button></div>
        <small>${book.readStatus === "reviewing" ? "已读 · 回顾" : "初读地图"}</small>
        <h2>${escapeHtml(book.title)}</h2><p>${escapeHtml(book.author)}</p>
        <div class="shelf-book-meta"><span>${escapeHtml(rating(book.weread?.rating))}</span><span>${book.dialogue?.notes?.length || 0} 轮讨论</span></div>
        ${generationCopy(book)}
      </div>
    </article>`;
  }).join("") : `<div class="empty-shelf"><strong>没有找到相应书籍</strong><p>换一个关键词，或从微信读书添加一本新书。</p></div>`;
  updateTimers();
}

function updateTimers() {
  document.querySelectorAll("[data-generation-start]").forEach((node) => {
    const started = new Date(node.dataset.generationStart).getTime();
    if (!Number.isFinite(started)) return;
    const seconds = Math.max(0, Math.floor((Date.now() - started) / 1000));
    node.textContent = seconds < 60 ? `${seconds} 秒` : `${Math.floor(seconds / 60)} 分 ${seconds % 60} 秒`;
  });
}

async function load() {
  const store = await request("/api/store");
  if (store.revision <= state.revision) return;
  state.store = store; state.revision = store.revision; render();
}

async function loadWereadStatus() {
  try {
    const status = await request("/api/weread/status");
    state.wereadConfigured = Boolean(status.configured);
    $("#open-weread-connect").textContent = state.wereadConfigured ? "微信读书已连接" : "连接微信读书";
    $("#open-weread-connect").classList.toggle("connected", state.wereadConfigured);
  } catch { state.wereadConfigured = false; }
}

function openDialog(id) { const dialog = $(id); if (!dialog.open) dialog.showModal(); }
function closeDialog(dialog) { if (dialog?.open) dialog.close(); }

$("#open-weread-connect").addEventListener("click", () => { $("#library-weread-key").value = ""; $("#library-weread-feedback").textContent = ""; openDialog("#weread-setup-dialog"); });
$("#open-add-book").addEventListener("click", () => { if (!state.wereadConfigured) { openDialog("#weread-setup-dialog"); return; } $("#book-search-input").value = ""; $("#book-search-results").innerHTML = ""; $("#book-search-feedback").textContent = ""; openDialog("#add-book-dialog"); setTimeout(() => $("#book-search-input").focus(), 80); });
document.addEventListener("click", (event) => { const button = event.target.closest("[data-close-dialog]"); if (button) closeDialog(button.closest("dialog")); });
$("#shelf-filter").addEventListener("input", (event) => { state.query = event.target.value.trim().toLowerCase(); render(); });

$("#book-search-form").addEventListener("submit", async (event) => {
  event.preventDefault(); const keyword = $("#book-search-input").value.trim(); if (!keyword) return;
  const button = $("#book-search-submit"); button.disabled = true; $("#book-search-feedback").textContent = "正在微信读书中搜索……";
  try {
    const data = await request("/api/weread/search", { method: "POST", body: JSON.stringify({ keyword }) });
    $("#book-search-feedback").textContent = data.results.length ? `为你找到 ${data.results.length} 个结果，请选择准确版本。` : "没有找到结果，试试更简短的书名。";
    $("#book-search-results").innerHTML = data.results.map((book, index) => `<button type="button" class="search-book-result" data-result-index="${index}" ${book.exists ? "disabled" : ""}>
      <span class="search-cover">${book.cover ? `<img src="${escapeHtml(book.cover)}" alt="" />` : "书"}</span><span><strong>${escapeHtml(book.title)}</strong><small>${escapeHtml(book.author || "作者信息暂无")}</small><em>${escapeHtml(rating(book.newRating))} · ${Number(book.readingCount || 0).toLocaleString("zh-CN")} 人在读${book.exists ? " · 已在书架" : ""}</em></span><i>${book.exists ? "已添加" : "选择"}</i>
    </button>`).join("");
    state.searchResults = data.results;
  } catch (error) { $("#book-search-feedback").textContent = error.message; if (/授权|API Key|连接微信读书/.test(error.message)) { closeDialog($("#add-book-dialog")); openDialog("#weread-setup-dialog"); } }
  finally { button.disabled = false; }
});

$("#book-search-results").addEventListener("click", (event) => {
  const button = event.target.closest("[data-result-index]"); if (!button || button.disabled) return;
  state.selected = state.searchResults[Number(button.dataset.resultIndex)];
  $("#confirm-book-preview").innerHTML = `<div class="confirm-book-preview"><span class="search-cover">${state.selected.cover ? `<img src="${escapeHtml(state.selected.cover)}" alt="" />` : "书"}</span><div><strong>${escapeHtml(state.selected.title)}</strong><p>${escapeHtml(state.selected.author)}</p><small>${escapeHtml(rating(state.selected.newRating))} · ${Number(state.selected.readingCount || 0).toLocaleString("zh-CN")} 人在读</small></div></div>`;
  closeDialog($("#add-book-dialog")); openDialog("#confirm-book-dialog");
});

$("#confirm-book-form").addEventListener("submit", async (event) => {
  event.preventDefault(); if (!state.selected) return; const button = $("#confirm-book-submit"); button.disabled = true; $("#confirm-book-feedback").textContent = "正在保存到书架……";
  try {
    const store = await request("/api/library/books", { method: "POST", body: JSON.stringify({ book: state.selected, mode: $("#confirm-book-mode").value }) });
    state.store = store; state.revision = store.revision; closeDialog($("#confirm-book-dialog")); render(); showToast("已加入书架，正在后台生成阅读地图");
  } catch (error) { $("#confirm-book-feedback").textContent = error.message; }
  finally { button.disabled = false; }
});

$("#shelf-grid").addEventListener("click", async (event) => {
  const open = event.target.closest("[data-open-book]");
  if (open && !open.disabled) { await request("/api/book/activate", { method: "POST", body: JSON.stringify({ bookId: open.dataset.openBook }) }); location.href = "/"; return; }
  const edit = event.target.closest("[data-edit-book]");
  if (edit) { const book = state.store.books[edit.dataset.editBook]; $("#edit-book-id").value = book.id; $("#edit-book-title").value = book.title; $("#edit-book-mode").value = book.readStatus || "reading"; $("#edit-book-feedback").textContent = ""; openDialog("#edit-book-dialog"); return; }
  const remove = event.target.closest("[data-delete-book]");
  if (remove) { const book = state.store.books[remove.dataset.deleteBook]; if (!confirm(`确定从书架删除《${book.title}》吗？\n\n阅读地图、全部对话和讨论沉淀会一起删除，且无法撤销。`)) return; try { const store = await request(`/api/library/books/${encodeURIComponent(book.id)}`, { method: "DELETE" }); state.store = store; state.revision = store.revision; render(); showToast("书籍及其对话已删除"); } catch (error) { showToast(error.message); } return; }
  const retry = event.target.closest("[data-retry-book]"); if (retry) { try { const store = await request(`/api/library/books/${encodeURIComponent(retry.dataset.retryBook)}/generate`, { method: "POST", body: "{}" }); state.store = store; state.revision = store.revision; render(); } catch (error) { showToast(error.message); } }
});

$("#edit-book-form").addEventListener("submit", async (event) => {
  event.preventDefault(); try { const store = await request(`/api/library/books/${encodeURIComponent($("#edit-book-id").value)}`, { method: "PATCH", body: JSON.stringify({ title: $("#edit-book-title").value.trim(), mode: $("#edit-book-mode").value }) }); state.store = store; state.revision = store.revision; closeDialog($("#edit-book-dialog")); render(); showToast("修改已保存"); } catch (error) { $("#edit-book-feedback").textContent = error.message; }
});

$("#weread-setup-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const apiKey = $("#library-weread-key").value.trim();
  const button = $("#library-weread-connect"); const feedback = $("#library-weread-feedback");
  if (!apiKey) { feedback.textContent = "请粘贴以 wrk- 开头的 API Key。"; return; }
  button.disabled = true; feedback.textContent = "正在验证微信读书授权……";
  try {
    await request("/api/weread/connect", { method: "POST", body: JSON.stringify({ apiKey }) });
    $("#library-weread-key").value = ""; state.wereadConfigured = true; closeDialog($("#weread-setup-dialog")); await loadWereadStatus(); showToast("微信读书已连接，可以添加书籍了");
  } catch (error) { feedback.textContent = error.message; }
  finally { button.disabled = false; }
});

await Promise.all([load(), loadWereadStatus()]); setInterval(load, 2500); setInterval(updateTimers, 1000);
