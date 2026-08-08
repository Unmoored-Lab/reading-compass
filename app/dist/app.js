const state = {
  store: null,
  book: null,
  activeMap: null,
  revision: 0,
  chatSending: false,
  activeDialogueJob: null,
  editingMessageId: "",
  renderedMessageCount: 0,
  archiveQuery: "",
  activeQuestionId: ""
};

const $ = (selector, parent = document) => parent.querySelector(selector);
const $$ = (selector, parent = document) => [...parent.querySelectorAll(selector)];

function initializeInformationArchitecture() {
  const bookStrip = $(".book-strip");
  const map = $("#stage-map");
  const dialogue = $("#stage-dialogue");
  bookStrip.after(map);
  map.after(dialogue);
}

initializeInformationArchitecture();

async function request(url, options = {}) {
  const response = await fetch(url, {
    headers: { "Content-Type": "application/json", ...(options.headers || {}) },
    ...options
  });
  const data = await response.json();
  if (!response.ok) {
    const error = new Error(data.error || "请求失败");
    error.status = response.status;
    error.payload = data;
    throw error;
  }
  return data;
}

function showToast(message) {
  const toast = $(".toast");
  toast.textContent = message;
  toast.classList.add("show");
  clearTimeout(showToast.timer);
  showToast.timer = setTimeout(() => toast.classList.remove("show"), 2400);
}

function escapeHtml(value = "") {
  return String(value).replace(/[&<>"']/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;"
  })[char]);
}

function escapeRegExp(value = "") {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function emphasizeTerms(value, terms = []) {
  const text = String(value || "");
  const vocabulary = [...new Set(terms.map((item) => String(item || "").trim()).filter((item) => item.length >= 2))]
    .sort((a, b) => b.length - a.length)
    .slice(0, 16);
  if (!vocabulary.length) return escapeHtml(text);
  const pattern = new RegExp(`(${vocabulary.map(escapeRegExp).join("|")})`, "g");
  const vocabularySet = new Set(vocabulary);
  return text.split(pattern).map((part) => vocabularySet.has(part)
    ? `<mark class="editorial-mark">${escapeHtml(part)}</mark>`
    : escapeHtml(part)).join("");
}

function renderEditorialText(value, terms = [], emphasizeLead = true) {
  const text = String(value || "");
  if (!emphasizeLead) return emphasizeTerms(text, terms);
  const lead = text.match(/^(.{8,64}?[，：；。！？])/);
  if (!lead) return emphasizeTerms(text, terms);
  return `<strong class="editorial-lead">${emphasizeTerms(lead[1], terms)}</strong>${emphasizeTerms(text.slice(lead[1].length), terms)}`;
}

function renderConcepts(concepts) {
  $("#concept-list").innerHTML = concepts.map((concept, index) => `
    <article class="concept-item">
      <span>0${index + 1}</span>
      <div><h4>${escapeHtml(concept.name)}</h4><p>${escapeHtml(concept.note)}</p></div>
    </article>
  `).join("");
}

function renderSummary(map, book) {
  const summary = map.summary || {};
  const overview = summary.overview?.length ? summary.overview : [map.promise, map.thesis];
  const conceptTerms = (map.concepts || []).map((concept) => concept.name);
  const insights = summary.keyInsights?.length
    ? summary.keyInsights
    : map.concepts.map((concept) => ({ title: concept.name, text: concept.note }));
  $("#book-brief").textContent = summary.brief || map.promise;
  $("#book-overview").innerHTML = overview.map((paragraph) => `<p>${renderEditorialText(paragraph, conceptTerms)}</p>`).join("");
  $("#book-thesis").textContent = map.thesis || summary.brief || map.promise;
  $("#key-insights-list").innerHTML = insights.map((item, index) => `
    <div class="key-insight"><span>0${index + 1}</span><div><b>${escapeHtml(item.title)}</b><p>${escapeHtml(item.text)}</p></div></div>
  `).join("");
  const weread = book.weread;
  $("#summary-evidence-note").textContent = weread?.syncedAt
    ? `本页依据微信读书核验版本、${weread.chapterCount} 个目录条目、${weread.popularHighlightCount} 条公开热门划线${weread.personalHighlightCount ? `及你的 ${weread.personalHighlightCount} 条个人划线` : ""}整理。热门划线只用于定位读者关注点，不等同于作者完整论证。`
    : "本页依据书籍公开结构与核心议题整理；尚未同步个人阅读证据，不冒充书中逐字原文。";
}

function renderStructure(nights) {
  $("#structure-list").innerHTML = nights.map((night, index) => `
    <article class="structure-item">
      <div class="structure-index"><span>0${index + 1}</span><small>${escapeHtml(night.depth)}</small></div>
      <div class="structure-copy">
        <small>${escapeHtml(night.role)}</small>
        <h4>${escapeHtml(night.title)}</h4>
        <strong>${escapeHtml(night.question)}</strong>
        <p>${escapeHtml(night.why)}</p>
        <div>${escapeHtml(night.focus)}</div>
      </div>
    </article>
  `).join("");
}

function renderPreview(preview, book) {
  if (!preview) return;
  const introParagraphs = preview.introParagraphs?.length ? preview.introParagraphs : [preview.brief];
  const verdictParagraphs = preview.verdictParagraphs?.length ? preview.verdictParagraphs : [preview.verdict];
  const previewTerms = (preview.terms || []).map((item) => item.name);
  $("#preview-brief").innerHTML = introParagraphs.map((item) => `<p>${renderEditorialText(item, previewTerms)}</p>`).join("");
  $("#preview-spoiler-boundary").textContent = preview.spoilerBoundary;
  $("#preview-verdict").innerHTML = verdictParagraphs.map((item) => `<p>${renderEditorialText(item, previewTerms)}</p>`).join("");
  $("#preview-for-readers").innerHTML = preview.forReaders.map((item) => `<li>${escapeHtml(item)}</li>`).join("");
  $("#preview-not-for-readers").innerHTML = preview.notForReaders.map((item) => `<li>${escapeHtml(item)}</li>`).join("");
  $("#preview-structure-heading").textContent = preview.structureHeading;
  $("#preview-structure-list").innerHTML = preview.structure.map((item, index) => {
    const explanation = item.explanation?.length ? item.explanation : [item.about];
    return `
    <article class="preview-structure-item">
      <div class="preview-range"><span>0${index + 1}</span><small>${escapeHtml(item.range)}</small></div>
      <div>
        <h4>${escapeHtml(item.title)}</h4>
        <div class="preview-structure-prose">${explanation.map((paragraph) => `<p>${renderEditorialText(paragraph, previewTerms)}</p>`).join("")}</div>
        <div class="preview-look-for"><b>理解关键</b>${escapeHtml(item.lookFor)}</div>
      </div>
    </article>
  `}).join("");
  $("#preview-concept-intro").textContent = preview.conceptIntro || "这里只解释阅读所需的最低含义，不提前代替作者完成论证。";
  $("#preview-term-list").innerHTML = preview.terms.map((item) => `
    <article class="preview-term"><b>${escapeHtml(item.name)}</b><p>${escapeHtml(item.note)}</p></article>
  `).join("");
  const weread = book.weread;
  $("#preview-evidence-note").textContent = weread?.syncedAt
    ? `本导览依据微信读书核验版本与 ${weread.chapterCount} 个目录条目整理，只描述章节功能和起始议题；已主动排除结局、关键转折与作者完整答案。`
    : "本导览只使用书籍公开结构和起始议题，不复述结局、关键转折或作者的完整答案。";
}

function renderTags(target, items, emptyText) {
  target.innerHTML = items?.length
    ? items.map((item) => `<span>${escapeHtml(item)}</span>`).join("")
    : `<span class="profile-empty">${escapeHtml(emptyText)}</span>`;
}

function formatArchiveDate(value) {
  if (!value) return "历史讨论";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "历史讨论";
  return new Intl.DateTimeFormat("zh-CN", { year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
}

function deriveSynthesis(dialogue) {
  const notes = dialogue.notes || [];
  const profile = dialogue.profile || {};
  const update = dialogue.mapUpdate || {};
  const synthesis = dialogue.synthesis || {};
  const concepts = [...new Set(notes.flatMap((note) => note.concepts || []))].slice(0, 6);
  return {
    summary: synthesis.summary || profile.summary || notes.slice(-2).map((note) => note.takeaway).filter(Boolean).join(" "),
    recommendations: synthesis.recommendations?.length
      ? synthesis.recommendations
      : (update.focus || []).slice(0, 4).map((item) => `下一次回看时，重点检验“${item}”在现实中的适用边界。`),
    connections: synthesis.connections?.length
      ? synthesis.connections
      : concepts.map((item) => `反复出现的概念“${item}”正在连接多轮问题。`),
    openQuestions: synthesis.openQuestions?.length
      ? synthesis.openQuestions
      : (profile.tensions?.length ? profile.tensions : profile.coreQuestions || []).slice(0, 4),
    readingPlan: synthesis.readingPlan || {},
    concepts
  };
}

function renderSynthesisList(target, items, emptyText) {
  target.innerHTML = items?.length
    ? items.map((item) => `<li>${escapeHtml(item)}</li>`).join("")
    : `<li class="synthesis-empty">${escapeHtml(emptyText)}</li>`;
}

function renderReadingPlan(plan = {}) {
  const score = Number(plan.recommendationScore);
  const hasScore = Number.isFinite(score) && score > 0;
  const normalizedScore = hasScore ? Math.max(0, Math.min(100, Math.round(score))) : 0;
  $("#personal-score-ring").style.setProperty("--score", normalizedScore);
  $("#personal-score-value").textContent = hasScore ? `${normalizedScore}%` : "—";
  $("#personal-score-heading").textContent = hasScore
    ? (normalizedScore >= 85 ? "现在值得优先读" : normalizedScore >= 70 ? "值得有选择地读" : "先解决更匹配的问题")
    : "讨论后生成";
  $("#personal-score-reason").textContent = plan.scoreReason
    || "开始讨论后，AI 会判断这本书是否适合你现在读，以及它能回答多少当前问题。";
  $("#reading-order-list").innerHTML = plan.order?.length
    ? plan.order.map((item, index) => `
      <div class="reading-order-item">
        <b>${String(index + 1).padStart(2, "0")}</b>
        <div><small>${escapeHtml(item.label)}</small><strong>${escapeHtml(item.chapters)}</strong><p>${escapeHtml(item.reason)}</p></div>
      </div>`).join("")
    : `<div class="reading-plan-empty">讨论后，这里会形成一条不必按目录顺序行进的个性化路线。</div>`;
  $("#close-reading-list").innerHTML = plan.closeReading?.length
    ? plan.closeReading.map((item) => `
      <div class="close-reading-item">
        <small>${escapeHtml(item.chapters)}</small><strong>${escapeHtml(item.title)}</strong><p>${escapeHtml(item.reason)}</p>
      </div>`).join("")
    : `<div class="reading-plan-empty">AI 会从你的问题中找出真正值得慢读、回读和做标记的章节。</div>`;
}

function findQuestionMessageId(dialogue, note) {
  if (note.questionMessageId) return note.questionMessageId;
  return dialogue.messages?.find((message) => message.role === "user" && message.content === note.question)?.id || "";
}

function renderDiscussionArchive(book) {
  const dialogue = book.dialogue || {};
  const notes = dialogue.notes || [];
  const synthesis = deriveSynthesis(dialogue);
  const query = state.archiveQuery.trim().toLowerCase();
  const visible = notes.filter((note) => !query || [note.title, note.question, note.takeaway, note.unresolved, ...(note.concepts || [])]
    .join(" ").toLowerCase().includes(query)).reverse();
  $("#synthesis-status").textContent = notes.length
    ? `基于 ${notes.length} 轮有效讨论 · ${formatArchiveDate(dialogue.updatedAt)}`
    : "等待第一轮讨论";
  $("#synthesis-overview").innerHTML = synthesis.summary
    ? `<span>总结</span><h4>你目前从这本书里真正关心的事</h4><div class="synthesis-copy">${synthesis.summary.split(/\n{2,}/).filter(Boolean).map((paragraph) => `<p>${renderEditorialText(paragraph, synthesis.concepts)}</p>`).join("")}</div>`
    : `<span>总结</span><h4>讨论之后，这里会出现一份新的理解</h4><p class="synthesis-empty-copy">AI 会跨越多轮对话，提炼你真正追问的主题，而不是复制某一次回答。</p>`;
  renderSynthesisList($("#synthesis-recommendations"), synthesis.recommendations, "暂时还没有行动建议；继续追问后会自动补充。");
  renderSynthesisList($("#synthesis-connections"), synthesis.connections, "暂时还没有形成跨问题的关联线索。");
  renderSynthesisList($("#synthesis-open-questions"), synthesis.openQuestions, "暂时没有需要保留的未决分歧。");
  renderReadingPlan(synthesis.readingPlan);
  $("#archive-count").textContent = notes.length
    ? `${notes.length} 个原始议题${query ? ` · 找到 ${visible.length} 个` : ""}`
    : "尚无原始议题";
  $("#archive-list").innerHTML = visible.length ? visible.map((note, index) => {
    const messageId = findQuestionMessageId(dialogue, note);
    return `
    <article class="archive-thread">
      <div class="archive-thread-index">${String(visible.length - index).padStart(2, "0")}</div>
      <div>
        <small>${escapeHtml(formatArchiveDate(note.createdAt))}${note.legacy ? " · 历史对话" : ""}</small>
        <strong>${escapeHtml(note.question || note.title || "一次书籍讨论")}</strong>
        ${note.concepts?.length ? `<div class="archive-concepts">${note.concepts.map((item) => `<span>${escapeHtml(item)}</span>`).join("")}</div>` : ""}
      </div>
      ${messageId ? `<button type="button" class="archive-jump" data-message-id="${escapeHtml(messageId)}">回到对话 ↑</button>` : ""}
    </article>`;
  }).join("") : `<div class="archive-empty">${notes.length ? "没有匹配的讨论。换一个关键词试试。" : "提出第一个问题后，核心内容会自动沉淀到这里。"}</div>`;
}

function renderDialogue(book) {
  const dialogue = book.dialogue || {};
  const messages = dialogue.messages || [];
  const questions = messages
    .map((message, index) => {
      const answer = messages.slice(index + 1).find((candidate) => candidate.role === "assistant" && candidate.status !== "failed");
      return { ...message, renderId: message.id || `legacy-message-${index}`, answerPreview: answer?.content || "" };
    })
    .filter((message) => message.role === "user");
  $("#chat-book-title").textContent = book.title;
  $("#question-nav-count").textContent = `${questions.length} 个问题`;
  $("#question-nav-list").innerHTML = questions.length ? questions.map((message, index) => `
    <button type="button" class="question-nav-item${state.activeQuestionId === message.renderId ? " active" : ""}"
      data-message-id="${escapeHtml(message.renderId)}"
      data-question="${escapeHtml(String(message.content || "").slice(0, 1200))}"
      data-answer-preview="${escapeHtml(String(message.answerPreview || "").replace(/\s+/g, " ").slice(0, 180))}"
      data-date="${escapeHtml(formatArchiveDate(message.createdAt))}"
      data-number="${String(index + 1).padStart(2, "0")}"
      aria-label="第 ${index + 1} 个问题：${escapeHtml(String(message.content || "").replace(/\s+/g, " ").slice(0, 100))}">
      <span class="question-nav-line" aria-hidden="true"></span>
    </button>
  `).join("") : `<div class="question-nav-empty" title="提问后，这里会形成问题导航">—</div>`;
  const container = $("#chat-messages");
  if (!messages.length && !state.chatSending) {
    container.innerHTML = `
      <div class="empty-chat">
        <div><span>“</span><p>先问一个真正困扰你的问题。你也可以讲述具体处境，让书中的概念接受现实检验。</p></div>
      </div>
    `;
  } else {
    container.innerHTML = messages.map((message, index) => {
      const renderId = message.id || `legacy-message-${index}`;
      return `
      <div class="message ${message.role} ${message.status === "failed" ? "failed" : ""} ${message.status === "stopped" ? "stopped" : ""}" id="message-${escapeHtml(renderId)}" data-message-id="${escapeHtml(renderId)}">
        <div class="message-avatar">${message.role === "assistant" ? "AI" : "你"}</div>
        <div class="message-body">
          <p>${escapeHtml(message.content)}</p>
          ${message.evidenceNote ? `<small>证据说明：${escapeHtml(message.evidenceNote)}</small>` : ""}
          ${message.status === "failed" ? `<small class="message-status">本轮未能生成回答${message.durationSeconds ? `（等待 ${escapeHtml(formatReadingTime(message.durationSeconds))}）` : ""}：${escapeHtml(message.failureReason || "可以重新发送这个问题。")} </small>` : ""}
          ${message.status === "stopped" ? `<small class="message-status">这轮回答已停止${message.durationSeconds ? `（等待 ${escapeHtml(formatReadingTime(message.durationSeconds))}）` : ""}，问题仍然保留。</small>` : ""}
          <div class="message-actions">
            ${message.role === "assistant" ? `<button type="button" data-message-action="copy" data-message-id="${escapeHtml(renderId)}">复制回答</button>` : ""}
            ${message.role === "user" && message.status !== "thinking" ? `<button type="button" data-message-action="copy" data-message-id="${escapeHtml(renderId)}">复制问题</button><button type="button" data-message-action="edit" data-message-id="${escapeHtml(renderId)}">编辑</button><button type="button" data-message-action="retry" data-message-id="${escapeHtml(renderId)}">${message.status === "complete" ? "重新回答" : "重新发送"}</button><button type="button" data-message-action="delete" data-message-id="${escapeHtml(renderId)}">删除</button>` : ""}
          </div>
        </div>
      </div>
    `}).join("") + (state.chatSending || messages.some((message) => message.status === "thinking")
      ? `<div class="thinking-row">AI 正在整理书中证据与此前对话<span class="thinking-dots"></span></div>`
      : "");
  }
  if (messages.length !== state.renderedMessageCount || state.chatSending) {
    requestAnimationFrame(() => { container.scrollTop = container.scrollHeight; });
    state.renderedMessageCount = messages.length;
  }
  const profile = dialogue.profile || {};
  $("#profile-summary").textContent = profile.summary || "开始讨论后，这里会逐步整理你的核心疑问、倾向与尚未解决的矛盾。";
  renderTags($("#profile-questions"), profile.coreQuestions, "等待第一个问题");
  renderTags($("#profile-positions"), profile.positions, "尚未形成");
  $("#memory-count").textContent = messages.length
    ? `已积累 ${messages.filter((message) => message.role === "user").length} 轮提问 · ${profile.coreQuestions?.length || 0} 个核心疑问`
    : "尚未形成对话记忆";

  const update = dialogue.mapUpdate || {};
  const hasPersonalization = Boolean(update.routeNote || update.focus?.length || update.readingQuestions?.length);
  $("#personal-map-label").textContent = hasPersonalization ? "根据你的讨论更新" : "个性化层 · 可选";
  $("#personal-map-heading").textContent = hasPersonalization
    ? (book.readStatus === "reviewing" ? "回顾地图正在吸收你的新判断" : "预备地图正在变得更像你的地图")
    : "默认地图已经可以直接使用";
  $("#map-route-note").textContent = update.routeNote || "这是依据书籍结构生成的默认路线；不提问也可以直接使用。";
  renderTags($("#map-focus-list"), update.focus?.length ? update.focus : book.map.concepts.slice(0, 3).map((item) => item.name), "默认地图");
  $("#map-dialogue-questions").innerHTML = update.readingQuestions?.length
    ? update.readingQuestions.map((item) => `<li>${escapeHtml(item)}</li>`).join("")
    : "<li>默认地图不要求先提问；需要时再用对话生成新的阅读问题。</li>";
  const prompts = (book.readStatus === "reviewing" && book.reviewDialoguePrompts?.length
    ? book.reviewDialoguePrompts
    : book.dialoguePrompts) || [
    "这本书最值得我带走什么？",
    "作者的核心概念如何用于现实？",
    "作者的论证哪里说得太满？"
  ];
  $("#prompt-chips").innerHTML = prompts.map((prompt) => `<button type="button">${escapeHtml(prompt)}</button>`).join("");
  renderDiscussionArchive(book);
}

function renderLibrary() {
  const switcher = $("#book-switcher");
  if (!switcher) return;
  const books = Object.values(state.store?.books || {});
  switcher.innerHTML = books.map((book) => `
    <button class="book-choice${book.id === state.store.activeBookId ? " active" : ""}" type="button" data-book-id="${escapeHtml(book.id)}">
      ${escapeHtml(book.title.replace(/：“.*$/, ""))}
    </button>
  `).join("");
}

function renderBook(book) {
  state.book = book;
  renderLibrary();
  const isReview = book.readStatus === "reviewing";
  const map = isReview && book.map.review ? { ...book.map, ...book.map.review } : book.map;
  state.activeMap = map;
  $("#preview-content").hidden = isReview;
  $("#review-content").hidden = !isReview;
  renderPreview(book.map.preview, book);
  const cover = book.cover || {
    kicker: "自由",
    title: "被讨厌\n的勇气",
    author: "岸见一郎 · 古贺史健"
  };
  $("#cover-kicker").textContent = cover.kicker;
  $("#cover-title").textContent = cover.title;
  $("#cover-author").textContent = cover.author;
  $("#book-status-pill").textContent = isReview
    ? "已读 · 回顾模式"
    : (book.weread?.syncedAt && !book.weread?.isStartReading ? "待读 · 初读模式" : "正在阅读");
  $("#book-title").textContent = book.title;
  $("#book-author").textContent = book.author;
  const availableModes = Array.isArray(book.availableModes) ? book.availableModes : [];
  const viewSwitch = $("#reading-view-switch");
  viewSwitch.hidden = availableModes.length < 2;
  viewSwitch.innerHTML = availableModes.length > 1 ? `
    <button type="button" data-view-mode="reading" class="${isReview ? "" : "active"}">初读地图</button>
    <button type="button" data-view-mode="reviewing" class="${isReview ? "active" : ""}">读后回顾</button>
  ` : "";
  $("#source-status").textContent = book.weread?.syncedAt ? book.sourceStatus : "尝试读取微信读书";
  $("#source-note").textContent = book.sourceNote;
  renderWereadMeta(book.weread);
  renderSummary(map, book);
  $("#book-promise").textContent = map.promise;
  $("#central-question").textContent = map.centralQuestion;
  $("#map-stage-label").textContent = isReview ? "REVIEW THE WHOLE BOOK" : "UNDERSTAND THE WHOLE BOOK";
  $("#map-heading").textContent = isReview ? "直接回顾整本书" : "先判断这本书是否值得读";
  $("#map-description").textContent = isReview
    ? "无需先回忆、填写或完成练习。这里直接重建全书内容、核心概念、论证结构和需要重新判断的地方。"
    : "只介绍书的形态、章节结构、阅读体验与进入方式；不交代结局、关键转折或作者最后给出的答案。";
  $("#structure-heading").textContent = map.structureHeading
    || (isReview ? "十次咨询，五段心理成长" : "五个夜晚，不是五篇独立的文章");
  $("#structure-hint").textContent = map.structureHint || "沿着作者的推进顺序，重建整本书。";
  $("#checkpoint-heading").textContent = isReview ? "回顾后，最值得保留的四个结论" : "读完这份总结，你应该已经能回答";
  renderConcepts(map.concepts);
  renderStructure(map.nights);
  $("#route-list").innerHTML = map.route.map((step) => `
    <div class="route-step"><span>${escapeHtml(step.label)}</span><p>${escapeHtml(step.detail)}</p></div>
  `).join("");
  $("#watchout-list").innerHTML = map.watchouts.map((item) => `
    <div class="watchout"><b>${escapeHtml(item.title)}</b><p>${escapeHtml(item.text)}</p></div>
  `).join("");
  $("#checkpoint-list").innerHTML = map.checkpoints.map((item) => `<li>${escapeHtml(item)}</li>`).join("");
  renderDialogue(book);
}

function formatReadingTime(seconds) {
  const minutes = Math.floor(Number(seconds || 0) / 60);
  if (minutes < 60) return `${minutes} 分钟`;
  return `${Math.floor(minutes / 60)} 小时 ${minutes % 60} 分钟`;
}

function formatWordCount(count) {
  const value = Number(count || 0);
  if (!value) return "待同步";
  if (value >= 10_000) return `${(value / 10_000).toFixed(value >= 100_000 ? 1 : 2).replace(/\.0$/, "")} 万字`;
  return `${value.toLocaleString("zh-CN")} 字`;
}

function formatEstimatedReadingTime(wordCount) {
  const minutes = Math.ceil(Number(wordCount || 0) / 400);
  if (!minutes) return "待同步";
  if (minutes < 60) return `约 ${minutes} 分钟`;
  const hours = Math.floor(minutes / 60);
  const remainder = minutes % 60;
  return remainder ? `约 ${hours} 小时 ${remainder} 分` : `约 ${hours} 小时`;
}

function normalizePlatformRating(value) {
  const rating = Number(value || 0);
  if (!rating) return 0;
  return rating > 100 && rating <= 1000 ? rating / 10 : rating;
}

function renderWereadMeta(weread) {
  const meta = $("#source-meta");
  const platformRating = normalizePlatformRating(weread?.rating);
  $("#book-recommend-value").textContent = platformRating ? `${platformRating.toFixed(1)}%` : "待同步";
  $("#book-recommend-count").textContent = weread?.ratingCount
    ? `${Number(weread.ratingCount).toLocaleString("zh-CN")} 人参与评价`
    : "平台读者评价";
  $("#book-word-count").textContent = formatWordCount(weread?.wordCount);
  $("#book-estimated-time").textContent = formatEstimatedReadingTime(weread?.wordCount);
  const ratingPanel = $("#weread-rating");
  ratingPanel.hidden = !platformRating;
  if (platformRating) {
    $("#weread-rating-value").textContent = `${platformRating.toFixed(1)}%`;
    $("#weread-rating-fill").style.width = `${Math.max(0, Math.min(100, platformRating))}%`;
    const details = [];
    if (weread?.ratingCount) details.push(`${Number(weread.ratingCount).toLocaleString("zh-CN")} 人参与评价`);
    if (weread?.deepRecommendValue) details.push(`资深会员推荐 ${Number(weread.deepRecommendValue).toFixed(1)}%`);
    $("#weread-rating-detail").textContent = details.join(" · ") || "来自微信读书平台";
  }
  if (!weread?.syncedAt) {
    meta.innerHTML = "";
    return;
  }
  const items = weread.isStartReading
    ? [`进度 ${weread.progress}%`, `阅读 ${formatReadingTime(weread.readingSeconds)}`]
    : ["微信读书无阅读记录"];
  items.push(`${weread.chapterCount} 个目录条目`, `${weread.personalHighlightCount} 条划线`, `${weread.personalThoughtCount} 条想法`);
  if (weread.wordCount) items.push(formatWordCount(weread.wordCount));
  meta.innerHTML = items.map((item) => `<span>${escapeHtml(item)}</span>`).join("");
}

function setWereadButton(label, { loading = false } = {}) {
  $("#source-status").textContent = label;
  $("#weread-action").disabled = loading;
}

function openWereadDialog() {
  const dialog = $("#weread-dialog");
  $(".dialog-feedback", dialog).textContent = "";
  $("#weread-key").value = "";
  if (!dialog.open) dialog.showModal();
  setTimeout(() => $("#weread-key").focus(), 80);
}

async function syncWeread({ userInitiated = false } = {}) {
  setWereadButton("正在尝试读取…", { loading: true });
  try {
    const store = await request("/api/weread/sync", { method: "POST", body: "{}" });
    state.store = store;
    state.revision = store.revision;
    renderBook(store.books[store.activeBookId]);
    setWereadButton(store.books[store.activeBookId].sourceStatus);
    showToast("微信读书数据已同步");
  } catch (error) {
    if (error.payload?.needsAuthorization) {
      setWereadButton("尝试读取微信读书");
      if (userInitiated) openWereadDialog();
    } else {
      setWereadButton("读取失败，点击重试");
      if (userInitiated) showToast(error.message);
    }
  } finally {
    $("#weread-action").disabled = false;
  }
}

async function load() {
  const store = await request("/api/store");
  if (!store.activeBookId || !store.books?.[store.activeBookId]) { location.replace("/library.html"); return; }
  if (store.revision <= state.revision) return;
  state.store = store;
  state.revision = store.revision;
  renderBook(store.books[store.activeBookId]);
}

async function migrateLegacy() {
  const legacyKeys = ["reading-compass", "reading-map", "weread-reading-task"];
  for (const key of legacyKeys) {
    const raw = localStorage.getItem(key);
    if (!raw) continue;
    try {
      const parsed = JSON.parse(raw);
      await request("/api/migrate", { method: "POST", body: JSON.stringify(parsed) });
      localStorage.removeItem(key);
      await load();
      showToast("旧版阅读任务已迁移");
    } catch {
      // Keep legacy data when migration cannot be confirmed.
    }
  }
}

$("#reading-view-switch").addEventListener("click", async (event) => {
  const button = event.target.closest("[data-view-mode]");
  if (!button || state.chatSending || button.dataset.viewMode === state.book.readStatus) return;
  button.disabled = true;
  try {
    const store = await request("/api/book/mode", {
      method: "POST",
      body: JSON.stringify({ bookId: state.book.id, mode: button.dataset.viewMode })
    });
    state.store = store;
    state.revision = store.revision;
    renderBook(store.books[store.activeBookId]);
    showToast(button.dataset.viewMode === "reviewing" ? "已切换到读后回顾" : "已切换到初读地图");
    $("#stage-map").scrollIntoView({ behavior: "smooth" });
  } catch (error) {
    showToast(error.message);
  } finally {
    button.disabled = false;
  }
});

$("#book-switcher")?.addEventListener("click", async (event) => {
  const button = event.target.closest("[data-book-id]");
  if (!button || button.dataset.bookId === state.store.activeBookId || state.chatSending) return;
  button.disabled = true;
  try {
    const store = await request("/api/book/activate", {
      method: "POST",
      body: JSON.stringify({ bookId: button.dataset.bookId })
    });
    state.store = store;
    state.revision = store.revision;
    state.renderedMessageCount = 0;
    state.archiveQuery = "";
    state.activeQuestionId = "";
    $("#archive-search").value = "";
    renderBook(store.books[store.activeBookId]);
    showToast(`已切换到《${store.books[store.activeBookId].title.replace(/：“.*$/, "")}》`);
    await syncWeread();
  } catch (error) {
    showToast(error.message);
  } finally {
    button.disabled = false;
  }
});

function formatElapsed(seconds) {
  const value = Math.max(0, Math.floor(Number(seconds || 0)));
  return value < 60 ? `${value} 秒` : `${Math.floor(value / 60)} 分 ${value % 60} 秒`;
}

function renderAgentProgress(job) {
  if (!job) { $("#agent-progress").hidden = true; return; }
  const elapsed = Number(job.elapsedSeconds || 0);
  const reportedStep = Math.max(1, Math.min(4, Number(job.step || 1)));
  const step = Math.max(reportedStep, elapsed >= 120 ? 4 : elapsed >= 50 ? 3 : 1);
  const fallback = step > reportedStep
    ? (step === 4 ? { stage: "正在完成回答与阅读地图", detail: "本轮内容较多，Agent 正在完成结构化回答并准备保存。" } : { stage: "正在核对并组织回答", detail: "书内证据与历史对话较多，Agent 正在把它们整理成连贯回答。" })
    : null;
  $("#agent-progress").hidden = false;
  $("#agent-progress-stage").textContent = fallback?.stage || job.stage || "正在处理";
  $("#agent-progress-detail").textContent = fallback?.detail || job.detail || "正在结合书籍证据组织回答。";
  $("#agent-progress-time").textContent = `已等待 ${formatElapsed(job.elapsedSeconds)}`;
  const timeBonus = Math.min(15, Number(job.elapsedSeconds || 0) / 8);
  $("#agent-progress-fill").style.width = `${Math.min(96, step * 21 + timeBonus)}%`;
  $$("#agent-progress-steps li").forEach((item, index) => {
    item.classList.toggle("complete", index + 1 < step);
    item.classList.toggle("active", index + 1 === step);
  });
}

function stopDialoguePolling() {
  clearInterval(state.dialoguePollTimer);
  clearInterval(state.dialogueClockTimer);
  state.dialoguePollTimer = null; state.dialogueClockTimer = null;
}

async function pollDialogueJob() {
  const job = state.activeDialogueJob; if (!job) return;
  try {
    const status = await request(`/api/dialogue/status?messageId=${encodeURIComponent(job.messageId)}`);
    Object.assign(job, status); renderAgentProgress(job);
    if (["complete", "failed", "stopped"].includes(status.status)) {
      stopDialoguePolling(); state.chatSending = false; state.activeDialogueJob = null;
      $("#chat-send").disabled = false; $("#agent-stop").disabled = false; $("#agent-state").classList.remove("thinking"); $("#agent-state").innerHTML = "<i></i> 本机 Agent 已就绪";
      await load();
      $("#chat-feedback").textContent = status.status === "complete" ? "本轮讨论已保存，并用于更新阅读地图。" : status.status === "stopped" ? "已停止回答；问题仍然保留，可以编辑或重新发送。" : (status.error || "本轮未能完成，你可以稍后重试。");
      renderAgentProgress(null);
      if (status.status === "complete") showToast("对话与个性化地图已保存");
    }
  } catch (error) { $("#agent-progress-detail").textContent = `暂时无法读取任务状态，仍在后台等待：${error.message}`; }
}

function beginDialoguePolling(messageId, createdAt = new Date().toISOString()) {
  if (!messageId || state.activeDialogueJob?.messageId === messageId) return;
  stopDialoguePolling(); state.chatSending = true;
  state.activeDialogueJob = { messageId, startedAt: createdAt, elapsedSeconds: Math.max(0, Math.floor((Date.now() - new Date(createdAt).getTime()) / 1000)), step: 1, stage: "正在整理问题与上下文", detail: "正在读取这本书的历史对话。" };
  $("#chat-send").disabled = true; $("#agent-stop").disabled = false; $("#agent-state").classList.add("thinking"); $("#agent-state").innerHTML = "<i></i> Agent 正在处理";
  renderAgentProgress(state.activeDialogueJob);
  state.dialogueClockTimer = setInterval(() => { if (!state.activeDialogueJob) return; state.activeDialogueJob.elapsedSeconds += 1; renderAgentProgress(state.activeDialogueJob); }, 1000);
  state.dialoguePollTimer = setInterval(pollDialogueJob, 1800); pollDialogueJob();
}

$("#chat-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  if (state.chatSending) return;
  const input = $("#chat-input");
  const content = input.value.trim();
  if (!content) {
    $("#chat-feedback").textContent = "先写下一个你真正想讨论的问题。";
    input.focus();
    return;
  }
  state.chatSending = true; $("#chat-feedback").textContent = "问题已交给本机 Agent；你可以看到等待时间与当前处理阶段。"; $("#chat-send").disabled = true;
  try {
    const job = await request("/api/dialogue/start", {
      method: "POST",
      body: JSON.stringify({ bookId: state.book.id, content, replaceMessageId: state.editingMessageId || undefined })
    });
    input.value = ""; state.editingMessageId = ""; $("#composer-edit-state").hidden = true; await load(); beginDialoguePolling(job.messageId);
  } catch (error) {
    state.chatSending = false; $("#chat-send").disabled = false;
    $("#chat-feedback").textContent = error.message;
  }
});

function editHistoricalMessage(messageId, sendImmediately = false) {
  const message = state.book?.dialogue?.messages?.find((item) => item.id === messageId && item.role === "user");
  if (!message || state.chatSending) return;
  state.editingMessageId = messageId;
  $("#chat-input").value = message.content;
  $("#composer-edit-state").hidden = false;
  $("#chat-input").focus();
  if (sendImmediately) $("#chat-form").requestSubmit();
}

function cancelMessageEdit() {
  state.editingMessageId = "";
  $("#composer-edit-state").hidden = true;
  $("#chat-input").value = "";
}

$("#cancel-message-edit").addEventListener("click", cancelMessageEdit);

$("#chat-messages").addEventListener("click", async (event) => {
  const button = event.target.closest("[data-message-action]"); if (!button) return;
  const messageId = button.dataset.messageId; const action = button.dataset.messageAction;
  const message = state.book?.dialogue?.messages?.find((item) => item.id === messageId);
  if (!message) return;
  if (action === "copy") {
    try { await navigator.clipboard.writeText(message.content); showToast(message.role === "user" ? "问题已复制" : "回答已复制"); } catch { showToast("复制失败，请手动选择文字"); }
    return;
  }
  if (state.chatSending) { showToast("请先停止当前回答，再调整历史问题"); return; }
  if (action === "edit") { editHistoricalMessage(messageId); return; }
  if (action === "retry") { editHistoricalMessage(messageId, true); return; }
  if (action === "delete") {
    if (!confirm(`确定删除这个问题及其对应回答吗？\n\n它也会从讨论索引和后续对话上下文中移除。`)) return;
    try {
      const store = await request(`/api/dialogue/messages/${encodeURIComponent(messageId)}`, { method: "DELETE" });
      state.store = store; state.revision = store.revision; state.renderedMessageCount = 0; if (state.editingMessageId === messageId) cancelMessageEdit(); renderBook(store.books[store.activeBookId]); showToast("这轮问答已删除");
    } catch (error) { showToast(error.message); }
  }
});

$("#agent-stop").addEventListener("click", async () => {
  const messageId = state.activeDialogueJob?.messageId; if (!messageId) return;
  const button = $("#agent-stop"); button.disabled = true;
  try { await request("/api/dialogue/stop", { method: "POST", body: JSON.stringify({ messageId }) }); $("#agent-progress-stage").textContent = "正在停止回答"; $("#agent-progress-detail").textContent = "正在安全终止本机 Agent，并保留你的问题。"; }
  catch (error) { showToast(error.message); button.disabled = false; }
});

$("#chat-input").addEventListener("keydown", (event) => {
  if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
    event.preventDefault();
    $("#chat-form").requestSubmit();
  }
});

$("#prompt-chips").addEventListener("click", (event) => {
  const button = event.target.closest("button");
  if (!button) return;
  $("#chat-input").value = button.textContent;
  $("#chat-input").focus();
});

function jumpToMessage(messageId) {
  const container = $("#chat-messages");
  const target = $$(".message", container).find((message) => message.dataset.messageId === messageId);
  if (!target) return;
  state.activeQuestionId = messageId;
  $$(".question-nav-item").forEach((item) => item.classList.toggle("active", item.dataset.messageId === messageId));
  target.scrollIntoView({ behavior: "smooth", block: "center" });
  target.classList.remove("message-focus");
  requestAnimationFrame(() => target.classList.add("message-focus"));
  setTimeout(() => target.classList.remove("message-focus"), 1800);
}

function showQuestionHover(button) {
  const card = $("#question-hover-card");
  const workspace = $(".chat-workspace");
  const navigator = $(".question-navigator");
  $("#question-hover-meta").textContent = `${button.dataset.number} · ${button.dataset.date}`;
  $("#question-hover-title").textContent = button.dataset.question || "历史问题";
  $("#question-hover-preview").textContent = button.dataset.answerPreview || "点击后查看这轮对话的完整回答。";
  card.hidden = false;
  const top = Math.max(12, Math.min(button.offsetTop - navigator.scrollTop - 8, workspace.clientHeight - 220));
  card.style.top = `${top}px`;
  requestAnimationFrame(() => card.classList.add("visible"));
}

function hideQuestionHover() {
  const card = $("#question-hover-card");
  card.classList.remove("visible");
  card.hidden = true;
}

$("#question-nav-list").addEventListener("mouseover", (event) => {
  const button = event.target.closest("button[data-message-id]");
  if (button) showQuestionHover(button);
});

$("#question-nav-list").addEventListener("focusin", (event) => {
  const button = event.target.closest("button[data-message-id]");
  if (button) showQuestionHover(button);
});

$(".question-navigator").addEventListener("mouseleave", hideQuestionHover);
$("#question-nav-list").addEventListener("focusout", (event) => {
  if (!event.currentTarget.contains(event.relatedTarget)) hideQuestionHover();
});

$("#question-nav-list").addEventListener("click", (event) => {
  const button = event.target.closest("button[data-message-id]");
  if (button) {
    jumpToMessage(button.dataset.messageId);
    hideQuestionHover();
  }
});

$("#archive-list").addEventListener("click", (event) => {
  const button = event.target.closest("button[data-message-id]");
  if (button) jumpToMessage(button.dataset.messageId);
});

$("#archive-search").addEventListener("input", (event) => {
  state.archiveQuery = event.currentTarget.value;
  renderDiscussionArchive(state.book);
});

$("#weread-action").addEventListener("click", () => syncWeread({ userInitiated: true }));
$(".dialog-close").addEventListener("click", () => $("#weread-dialog").close());
$("#weread-dialog").addEventListener("click", (event) => {
  if (event.target === event.currentTarget) event.currentTarget.close();
});
$("#weread-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const apiKey = $("#weread-key").value.trim();
  const button = $(".dialog-primary", event.currentTarget);
  const feedback = $(".dialog-feedback", event.currentTarget);
  feedback.textContent = "";
  button.disabled = true;
  button.firstChild.textContent = "正在验证授权… ";
  try {
    await request("/api/weread/connect", {
      method: "POST",
      body: JSON.stringify({ apiKey })
    });
    $("#weread-key").value = "";
    $("#weread-dialog").close();
    showToast("授权成功，正在读取这本书");
    await syncWeread({ userInitiated: true });
  } catch (error) {
    feedback.textContent = error.message;
  } finally {
    button.disabled = false;
    button.firstChild.textContent = "保存、验证并读取这本书 ";
  }
});

$$("[data-jump]").forEach((button) => button.addEventListener("click", () => {
  const target = $(`#${button.dataset.jump}`);
  target.scrollIntoView({ behavior: "smooth" });
}));

const stageObserver = new IntersectionObserver((entries) => {
  const visible = entries.filter((entry) => entry.isIntersecting).sort((a, b) => b.intersectionRatio - a.intersectionRatio)[0];
  if (!visible) return;
  $$(".nav-item").forEach((item) => item.classList.toggle("active", item.dataset.jump === visible.target.id));
}, { threshold: [.25, .55] });
stageObserver.observe($("#stage-dialogue"));
stageObserver.observe($("#stage-map"));

await load();
await migrateLegacy();
const pendingMessage = [...(state.book?.dialogue?.messages || [])].reverse().find((message) => message.status === "thinking" && message.id);
if (pendingMessage) beginDialoguePolling(pendingMessage.id, pendingMessage.createdAt);
setInterval(() => load().catch(() => {}), 4000);
