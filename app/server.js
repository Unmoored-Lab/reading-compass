import { createServer } from "node:http";
import { readFile, mkdir, rename, writeFile, unlink } from "node:fs/promises";
import { createReadStream } from "node:fs";
import { extname, join, normalize, resolve } from "node:path";
import { execFile, spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { homedir, userInfo } from "node:os";

const HOST = process.env.HOST || "127.0.0.1";
const PORT = Number(process.env.PORT || 43127);
const ROOT = resolve(process.cwd(), "dist");
const DATA_DIR = resolve(process.env.READING_COMPASS_DATA_PATH || join(process.cwd(), "data"));
const STORE_PATH = join(DATA_DIR, "store.json");
const CREDENTIALS_PATH = join(DATA_DIR, "credentials.json");
const WEREAD_KEYCHAIN_SERVICE = process.env.READING_COMPASS_KEYCHAIN_SERVICE || "codex-weread-api-key";
const WEREAD_KEYCHAIN_ACCOUNT = process.env.READING_COMPASS_KEYCHAIN_ACCOUNT || userInfo().username;
const WEREAD_GATEWAY = "https://i.weread.qq.com/api/agent/gateway";
const WEREAD_SKILL_VERSION = "1.0.4";
const CODEX_CLI = process.env.CODEX_CLI || "/Applications/ChatGPT.app/Contents/Resources/codex";
const DIALOGUE_SCHEMA_PATH = resolve(process.cwd(), "dialogue-output.schema.json");
const BOOK_GENERATION_SCHEMA_PATH = resolve(process.cwd(), "book-generation-output.schema.json");
const dialogueJobs = new Map();
const bookGenerationJobs = new Map();
let fullRefreshState = { status: "idle", completed: 0, total: 0, currentBookId: "", startedAt: null, completedAt: null };

const CURRENT_SCHEMA_VERSION = 14;
const initialStore = {
  schemaVersion: CURRENT_SCHEMA_VERSION,
  revision: 1,
  activeBookId: "",
  books: {},
  updatedAt: new Date().toISOString()
};

let writeQueue = Promise.resolve();

async function ensureStore() {
  await mkdir(DATA_DIR, { recursive: true });
  let raw;
  try {
    raw = await readFile(STORE_PATH, "utf8");
  } catch {
    await atomicWrite(initialStore);
    return;
  }
  const store = JSON.parse(raw);
  const previousSchema = Number(store.schemaVersion || 1);
  store.books ||= {};
  for (const book of Object.values(store.books)) {
    migrateDialogueNotes(book);
    migrateDialogueIntelligence(book);
    ensureDialogue(book);
    if (book.readStatus === "reviewing") ensureReview(book);
    book.generation ||= { status: "complete", stage: "阅读地图已生成", startedAt: null, completedAt: store.updatedAt || new Date().toISOString(), error: "" };
  }
  if (!store.activeBookId || !store.books[store.activeBookId]) store.activeBookId = Object.keys(store.books)[0] || "";
  store.schemaVersion = CURRENT_SCHEMA_VERSION;
  if (previousSchema !== CURRENT_SCHEMA_VERSION) {
    store.revision = Number(store.revision || 0) + 1;
    store.updatedAt = new Date().toISOString();
    await atomicWrite(store);
  }
}

async function atomicWrite(store) {
  const temp = `${STORE_PATH}.tmp`;
  await writeFile(temp, `${JSON.stringify(store, null, 2)}\n`, "utf8");
  await rename(temp, STORE_PATH);
}

async function readStore() {
  await ensureStore();
  const store = JSON.parse(await readFile(STORE_PATH, "utf8"));
  for (const book of Object.values(store.books || {})) {
    book.generation ||= { status: "complete", stage: "阅读地图已生成", startedAt: null, completedAt: null, error: "" };
    ensureDialogue(book);
    if (book.readStatus === "reviewing") ensureReview(book);
  }
  return store;
}

function ensureDialogue(book) {
  book.dialogue ||= {};
  book.dialogue.messages ||= [];
  book.dialogue.notes ||= [];
  book.dialogue.profile ||= {};
  book.dialogue.profile.summary ||= "";
  book.dialogue.profile.coreQuestions ||= [];
  book.dialogue.profile.positions ||= [];
  book.dialogue.profile.tensions ||= [];
  book.dialogue.synthesis ||= {};
  book.dialogue.synthesis.summary ||= "";
  book.dialogue.synthesis.recommendations ||= [];
  book.dialogue.synthesis.connections ||= [];
  book.dialogue.synthesis.openQuestions ||= [];
  book.dialogue.synthesis.readingPlan ||= { recommendationScore: 0, scoreReason: "", order: [], closeReading: [] };
  book.dialogue.mapUpdate ||= {};
  book.dialogue.mapUpdate.focus ||= [];
  book.dialogue.mapUpdate.readingQuestions ||= [];
  book.dialogue.mapUpdate.routeNote ||= "";
  book.dialogue.updatedAt ||= null;
  return book.dialogue;
}

function migrateDialogueIntelligence(book) {
  const dialogue = ensureDialogue(book);
  let cursor = 0;
  for (const note of dialogue.notes) {
    if (note.questionMessageId) continue;
    let questionIndex = dialogue.messages.findIndex((message, index) => index >= cursor
      && message.role === "user"
      && String(message.content || "").trim() === String(note.question || "").trim());
    if (questionIndex < 0) questionIndex = dialogue.messages.findIndex((message, index) => index >= cursor && message.role === "user");
    if (questionIndex < 0) continue;
    const answerIndex = dialogue.messages.findIndex((message, index) => index > questionIndex && message.role === "assistant" && message.status !== "failed");
    note.questionMessageId = dialogue.messages[questionIndex]?.id || "";
    note.answerMessageId = answerIndex >= 0 ? dialogue.messages[answerIndex]?.id || "" : "";
    cursor = answerIndex >= 0 ? answerIndex + 1 : questionIndex + 1;
  }
  if (!dialogue.synthesis.summary) dialogue.synthesis.summary = dialogue.profile.summary || "";
  if (!dialogue.synthesis.recommendations.length) {
    dialogue.synthesis.recommendations = (dialogue.mapUpdate.focus || []).slice(0, 4)
      .map((item) => `下一次回看时，重点检验“${item}”在现实中的适用边界。`);
  }
  if (!dialogue.synthesis.connections.length) {
    const concepts = [...new Set(dialogue.notes.flatMap((note) => note.concepts || []))].slice(0, 5);
    dialogue.synthesis.connections = concepts.map((item) => `多轮讨论都触及“${item}”，可以把它作为连接书中概念与个人经验的线索。`);
  }
  if (!dialogue.synthesis.openQuestions.length) {
    dialogue.synthesis.openQuestions = (dialogue.profile.tensions?.length
      ? dialogue.profile.tensions
      : dialogue.profile.coreQuestions || []).slice(0, 4);
  }
}

function migrateDialogueNotes(book) {
  const dialogue = ensureDialogue(book);
  if (dialogue.notes.length) return;
  for (let index = 0; index < dialogue.messages.length; index += 1) {
    const user = dialogue.messages[index];
    if (user?.role !== "user" || user.status === "failed") continue;
    const assistant = dialogue.messages.slice(index + 1).find((message) => message.role === "assistant" && message.status !== "failed");
    if (!assistant) continue;
    const question = String(user.content || "").trim();
    const answer = String(assistant.content || "").trim();
    dialogue.notes.push({
      id: `legacy-${assistant.id || user.id || index}`,
      title: question.split("\n")[0].slice(0, 80) || "一次书籍讨论",
      question: question.slice(0, 1200),
      takeaway: answer.slice(0, 700),
      unresolved: "",
      concepts: [],
      evidenceNote: String(assistant.evidenceNote || "历史对话迁移：可展开查看原回答摘要。"),
      questionMessageId: user.id || "",
      answerMessageId: assistant.id || "",
      createdAt: assistant.createdAt || user.createdAt || new Date().toISOString(),
      legacy: true
    });
    index = dialogue.messages.indexOf(assistant);
  }
}

function ensureReview(book) {
  book.review ||= {};
  book.review.recall ||= "";
  book.review.lingeringScene ||= "";
  book.review.thenVsNow ||= "";
  book.review.currentSituation ||= "";
  book.review.updatedAt ||= null;
  return book.review;
}

function keychain(args) {
  return new Promise((resolvePromise, rejectPromise) => {
    execFile("/usr/bin/security", args, { encoding: "utf8", timeout: 10_000 }, (error, stdout) => {
      if (error) return rejectPromise(error);
      resolvePromise(stdout.trim());
    });
  });
}

async function readWereadKey() {
  if (process.env.WEREAD_API_KEY?.startsWith("wrk-")) {
    return { apiKey: process.env.WEREAD_API_KEY, source: "environment" };
  }
  try {
    const apiKey = await keychain([
      "find-generic-password",
      "-a", WEREAD_KEYCHAIN_ACCOUNT,
      "-s", WEREAD_KEYCHAIN_SERVICE,
      "-w"
    ]);
    if (apiKey.startsWith("wrk-")) {
      return { apiKey, source: "keychain" };
    }
  } catch {
    // Keychain item has not been created yet.
  }
  try {
    const credentials = JSON.parse(await readFile(CREDENTIALS_PATH, "utf8"));
    if (credentials.apiKey?.startsWith("wrk-")) {
      return { apiKey: credentials.apiKey, source: "local" };
    }
  } catch {
    // No local credentials yet.
  }
  return null;
}

async function saveWereadKey(apiKey) {
  await keychain([
    "add-generic-password",
    "-U",
    "-a", WEREAD_KEYCHAIN_ACCOUNT,
    "-s", WEREAD_KEYCHAIN_SERVICE,
    "-w", apiKey
  ]);
}

class WereadUpgradeError extends Error {
  constructor(message) {
    super(message);
    this.name = "WereadUpgradeError";
  }
}

async function wereadRequest(apiKey, payload) {
  const response = await fetch(WEREAD_GATEWAY, {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${apiKey}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({ ...payload, skill_version: WEREAD_SKILL_VERSION }),
    signal: AbortSignal.timeout(20_000)
  });
  const data = await response.json().catch(() => ({}));
  if (data.upgrade_info) {
    throw new WereadUpgradeError(data.upgrade_info.message || "微信读书 skill 需要升级后才能继续");
  }
  if (!response.ok || (data.errcode != null && Number(data.errcode) !== 0)) {
    throw new Error(data.errmsg || data.message || `微信读书接口返回 ${response.status}`);
  }
  return data;
}

function findBookResult(search, title) {
  const candidates = (search.results || []).flatMap((group) => group.books || []);
  const normalized = String(title).replace(/\s/g, "");
  return candidates.find((item) => String(item.bookInfo?.title || "").replace(/\s/g, "") === normalized)
    || candidates[0]
    || null;
}

async function syncWereadBook(apiKey, book, exactBookId = "") {
  const search = await wereadRequest(apiKey, {
    api_name: "/store/search",
    keyword: book.title,
    scope: 10
  });
  const candidates = (search.results || []).flatMap((group) => group.books || []);
  const match = (exactBookId && candidates.find((item) => String(item.bookInfo?.bookId) === String(exactBookId))) || findBookResult(search, book.title);
  if (!match?.bookInfo?.bookId) {
    throw new Error(`没有在微信读书找到《${book.title}》`);
  }
  const bookId = match.bookInfo.bookId;
  const [info, chapterInfo, progress, bookmarks, thoughts, popular, publicReviews] = await Promise.all([
    wereadRequest(apiKey, { api_name: "/book/info", bookId }),
    wereadRequest(apiKey, { api_name: "/book/chapterinfo", bookId }),
    wereadRequest(apiKey, { api_name: "/book/getprogress", bookId }),
    wereadRequest(apiKey, { api_name: "/book/bookmarklist", bookId }),
    wereadRequest(apiKey, { api_name: "/review/list/mine", bookid: bookId, count: 20 }),
    wereadRequest(apiKey, { api_name: "/book/bestbookmarks", bookId, chapterUid: 0, synckey: 0 }),
    wereadRequest(apiKey, { api_name: "/review/list", bookId, reviewListType: 0, count: 10 }).catch(() => null)
  ]);
  const chapters = (chapterInfo.chapters || []).map((chapter) => ({
    chapterUid: chapter.chapterUid,
    chapterIdx: chapter.chapterIdx,
    level: chapter.level,
    title: String(chapter.title || "").slice(0, 180),
    wordCount: Number(chapter.wordCount || 0)
  })).slice(0, 120);
  const chapterWordCount = chapters.reduce((sum, chapter) => sum + Number(chapter.wordCount || 0), 0);
  const chapterNames = new Map(chapters.map((chapter) => [String(chapter.chapterUid), chapter.title]));
  const personalHighlights = (bookmarks.updated || []).map((item) => ({
    chapter: chapterNames.get(String(item.chapterUid)) || "",
    text: String(item.markText || "").slice(0, 600)
  })).filter((item) => item.text).slice(0, 80);
  const personalThoughts = (thoughts.reviews || []).map((item) => item.review || item).map((item) => ({
    chapter: item.chapterName || chapterNames.get(String(item.chapterUid)) || "",
    quote: String(item.abstract || "").slice(0, 500),
    thought: String(item.content || "").slice(0, 800)
  })).filter((item) => item.quote || item.thought).slice(0, 60);
  const popularHighlights = (popular.items || []).map((item) => ({
    chapter: chapterNames.get(String(item.chapterUid)) || "",
    text: String(item.markText || "").slice(0, 600),
    readers: Number(item.totalCount || 0)
  })).filter((item) => item.text).slice(0, 20);
  return {
    bookId,
    title: info.title || match.bookInfo.title,
    author: info.author || match.bookInfo.author,
    translator: info.translator || "",
    cover: info.cover || match.bookInfo.cover || "",
    publisher: info.publisher || match.bookInfo.publisher || "",
    publishTime: info.publishTime || "",
    category: info.category || match.bookInfo.category || "",
    isbn: info.isbn || "",
    wordCount: Number(info.wordCount || chapterWordCount || 0),
    rating: Number(info.newRating ?? match.newRating ?? 0),
    ratingCount: Number(info.newRatingCount ?? match.newRatingCount ?? 0),
    readingCount: Number(match.readingCount || 0),
    deepRecommendValue: Number(publicReviews?.deepVRecommendValue || 0) / 10,
    deepRecommendCount: Number(publicReviews?.deepVUniqueCount || 0),
    progress: Number(progress.book?.progress || 0),
    readingSeconds: Number(progress.book?.recordReadingTime || 0),
    isStartReading: Boolean(progress.book?.isStartReading),
    lastReadAt: Number(progress.book?.updateTime || 0),
    chapterCount: Array.isArray(chapterInfo.chapters) ? chapterInfo.chapters.length : 0,
    personalHighlightCount: Array.isArray(bookmarks.updated) ? bookmarks.updated.length : 0,
    personalThoughtCount: Number(thoughts.totalCount || 0),
    popularHighlightCount: Number(popular.totalCount || 0),
    evidence: {
      intro: String(info.intro || "").slice(0, 1800),
      chapters,
      personalHighlights,
      personalThoughts,
      popularHighlights
    },
    deepLink: info.deepLink || match.bookInfo.deepLink || "",
    syncedAt: new Date().toISOString()
  };
}

function slugForWereadBook(bookId) {
  return `weread-${String(bookId).replace(/[^a-zA-Z0-9_-]/g, "-").slice(0, 100)}`;
}

function safeSearchBook(item) {
  const info = item?.bookInfo || item || {};
  return {
    bookId: String(info.bookId || "").slice(0, 160),
    title: String(info.title || "").slice(0, 180),
    author: String(info.author || "").slice(0, 180),
    cover: String(info.cover || "").slice(0, 800),
    intro: String(info.intro || "").slice(0, 1800),
    publisher: String(info.publisher || "").slice(0, 180),
    category: String(info.category || "").slice(0, 120),
    deepLink: String(info.deepLink || "").slice(0, 800),
    readingCount: Number(item?.readingCount || info.readingCount || 0),
    newRating: Number(item?.newRating ?? info.newRating ?? 0),
    newRatingCount: Number(item?.newRatingCount ?? info.newRatingCount ?? 0)
  };
}

function buildBookSkeleton(selection, mode = "reading") {
  const id = slugForWereadBook(selection.bookId);
  return {
    id,
    title: selection.title,
    author: selection.author,
    format: "微信读书电子书",
    coverUrl: selection.cover,
    sourceStatus: "正在读取微信读书版本",
    sourceNote: "已确认版本，正在读取书籍简介、目录与评分。",
    readStatus: mode === "reviewing" ? "reviewing" : "reading",
    availableModes: ["reading", "reviewing"],
    generation: { status: "queued", stage: "等待读取微信读书资料", startedAt: new Date().toISOString(), completedAt: null, error: "" },
    weread: { bookId: selection.bookId, title: selection.title, author: selection.author, cover: selection.cover, rating: selection.newRating, ratingCount: selection.newRatingCount, readingCount: selection.readingCount },
    cover: { kicker: "阅读", title: selection.title.slice(0, 14), author: selection.author },
    task: { mode: mode === "reviewing" ? "回顾" : "理解", motivation: "", priorKnowledge: "", questions: [], outcome: "" },
    dialoguePrompts: ["这本书最值得我理解什么？", "作者的核心观点如何用于现实？", "这本书有哪些需要保留怀疑的地方？"],
    reviewDialoguePrompts: ["帮我检验：我记住的重点准确吗？", "哪些观点值得重新判断？", "怎样把这本书迁移到当前生活？"],
    dialogue: { messages: [], notes: [], profile: { summary: "", coreQuestions: [], positions: [], tensions: [] }, synthesis: { summary: "", recommendations: [], connections: [], openQuestions: [], readingPlan: { recommendationScore: 0, scoreReason: "", order: [], closeReading: [] } }, mapUpdate: { focus: [], readingQuestions: [], routeNote: "" }, updatedAt: null },
    map: null
  };
}

function generationPrompt(book) {
  const evidence = book.weread?.evidence || {};
  return `你是“读前地图”编辑。请依据下面微信读书返回的官方简介与目录，为一本书生成两种互相区分的阅读内容：无剧透初读地图，以及允许讨论全书的读后回顾。

要求：
1. 只能把简介、目录与已有结构证据当作可核验事实；不要冒充读过未提供的全文，不编造原句、页码或具体情节。
2. preview 的 introParagraphs 写 2—4 段，回答“这是一本什么样的书”；verdictParagraphs 写至少两段阅读判断。小说必须避免关键情节和结局剧透。
3. chapters 依据真实目录分成 3—12 个阅读段落；range 使用目录中真实章节或合理连续范围，explanation 要深入浅出，不要只改写目录。
4. review 面向已经读过的人，直接重建全书核心论证、概念与值得保留的判断；证据不足时保持概括，不虚构细节。
5. concepts 可多于 3 个；每个概念解释其阅读意义。
6. 所有内容用自然、清晰、易读的中文。不要写元话语，不要提及自己是模型。

书籍证据：
${JSON.stringify({ title: book.title, author: book.author, intro: evidence.intro || "", chapters: (evidence.chapters || []).slice(0, 120), category: book.weread?.category || "", publisher: book.weread?.publisher || "" })}

只输出符合 JSON Schema 的对象。`;
}

function mapFromGeneration(book, result) {
  const chapters = Array.isArray(result.chapters) ? result.chapters : [];
  const concepts = (result.concepts || []).map((item, index) => ({ ...item, x: 12 + (index * 23) % 72, y: 14 + (index * 31) % 68 }));
  const nights = chapters.map((item, index) => ({ id: index + 1, title: `${item.range} · ${item.title}`, role: item.role, question: item.question, focus: item.lookFor, depth: item.depth, why: item.explanation.join(" ") }));
  const route = chapters.slice(0, 6).map((item, index) => ({ label: index === 0 ? "先读" : index === chapters.length - 1 ? "收束" : `第 ${index + 1} 步`, detail: `${item.range}：${item.lookFor}`, tone: "warm" }));
  return {
    promise: result.identity.promise,
    centralQuestion: result.identity.centralQuestion,
    thesis: result.identity.thesis,
    structureHeading: `沿着 ${chapters.length} 个阅读段落理解全书`,
    structureHint: "依据微信读书目录重组为更易理解的阅读路径。",
    preview: {
      introParagraphs: result.preview.introParagraphs,
      brief: result.preview.introParagraphs[0] || "",
      spoilerBoundary: result.preview.spoilerBoundary,
      verdictParagraphs: result.preview.verdictParagraphs,
      verdict: result.preview.verdictParagraphs[0] || "",
      forReaders: result.preview.forReaders,
      notForReaders: result.preview.notForReaders,
      structureHeading: `先看清这本书的 ${chapters.length} 段结构`,
      structure: chapters.map((item) => ({ range: item.range, title: item.title, about: item.explanation[0] || "", explanation: item.explanation, lookFor: item.lookFor })),
      conceptIntro: result.preview.conceptIntro,
      terms: result.concepts,
      experience: {}, questions: []
    },
    summary: result.review,
    concepts,
    nights,
    route,
    watchouts: result.watchouts,
    checkpoints: result.review.checkpoints,
    review: {
      promise: result.identity.promise,
      centralQuestion: result.identity.centralQuestion,
      thesis: result.identity.thesis,
      summary: result.review,
      concepts, nights, route,
      watchouts: result.watchouts,
      checkpoints: result.review.checkpoints,
      structureHeading: `用 ${chapters.length} 个段落重建全书`,
      structureHint: "面向已经读过的人，直接回到核心论证与判断。"
    }
  };
}

function runBookGenerationAgent(book, onProgress = () => {}) {
  return new Promise((resolvePromise, rejectPromise) => {
    const outputPath = join(DATA_DIR, `book-agent-${randomUUID()}.json`);
    const args = ["exec", "--ephemeral", "--ignore-rules", "--skip-git-repo-check", "--sandbox", "read-only", "-c", "model_reasoning_effort=\"low\"", "-C", process.cwd(), "--output-schema", BOOK_GENERATION_SCHEMA_PATH, "-o", outputPath, "-"];
    const child = spawn(CODEX_CLI, args, { stdio: ["pipe", "ignore", "pipe"], env: { ...process.env, HOME: process.env.HOME || homedir() } });
    let stderr = "";
    const timer = setTimeout(() => child.kill("SIGTERM"), 300_000);
    child.stderr.on("data", (chunk) => { stderr = `${stderr}${chunk}`.slice(-12_000); });
    child.on("error", (error) => { clearTimeout(timer); rejectPromise(error); });
    child.on("close", async (code, signal) => {
      clearTimeout(timer);
      try {
        if (signal) throw new Error("生成超过 5 分钟，已暂停本轮任务");
        if (code !== 0) throw new Error(stderr.match(/ERROR:[^\n]*/)?.[0] || "地图生成 Agent 暂时不可用");
        onProgress("正在保存两种阅读地图");
        resolvePromise(JSON.parse(await readFile(outputPath, "utf8")));
      } catch (error) { rejectPromise(error); }
      finally { await unlink(outputPath).catch(() => {}); }
    });
    onProgress("正在理解目录与全书结构");
    child.stdin.end(generationPrompt(book));
  });
}

async function processBookGeneration(bookId) {
  if (bookGenerationJobs.has(bookId)) return;
  const job = { startedAt: Date.now() }; bookGenerationJobs.set(bookId, job);
  const updateStage = async (stage) => updateStore((store) => { const book = store.books[bookId]; if (book) { book.generation.status = "processing"; book.generation.stage = stage; } });
  try {
    await updateStage("正在读取微信读书版本、目录与评分");
    const credentials = await readWereadKey(); if (!credentials) throw new Error("需要先授权微信读书");
    const current = await readStore(); const seed = current.books[bookId]; if (!seed) return;
    const synced = await syncWereadBook(credentials.apiKey, seed, seed.weread?.bookId);
    const withEvidence = await updateStore((store) => { const book = store.books[bookId]; if (!book) return; book.weread = synced; book.author = synced.author || book.author; book.coverUrl = synced.cover || book.coverUrl; book.sourceStatus = "微信读书数据已核验"; book.sourceNote = `已读取微信读书版本、${synced.chapterCount} 个目录条目与评分，正在生成阅读地图。`; book.generation.stage = "正在构建初读地图与读后回顾"; });
    const result = await runBookGenerationAgent(withEvidence.books[bookId], (stage) => { updateStage(stage).catch(() => {}); });
    await updateStore((store) => { const book = store.books[bookId]; if (!book) return; book.map = mapFromGeneration(book, result); book.cover = { kicker: result.identity.kicker, title: book.title.slice(0, 14), author: book.author }; book.dialoguePrompts = result.dialoguePrompts; book.reviewDialoguePrompts = result.dialoguePrompts; book.generation = { status: "complete", stage: "阅读地图已生成", startedAt: book.generation.startedAt, completedAt: new Date().toISOString(), error: "" }; book.sourceNote = `已读取微信读书版本、${book.weread.chapterCount} 个目录条目与公开热门划线。`; });
  } catch (error) {
    await updateStore((store) => { const book = store.books[bookId]; if (book) book.generation = { ...book.generation, status: "failed", stage: "生成未完成", error: String(error.message || error).slice(0, 500), completedAt: new Date().toISOString() }; }).catch(() => {});
  } finally { bookGenerationJobs.delete(bookId); }
}

async function processFullLibraryRefresh(bookIds) {
  fullRefreshState = { status: "processing", completed: 0, total: bookIds.length, currentBookId: "", startedAt: new Date().toISOString(), completedAt: null };
  for (const bookId of bookIds) {
    fullRefreshState.currentBookId = bookId;
    await processBookGeneration(bookId);
    fullRefreshState.completed += 1;
  }
  fullRefreshState = { ...fullRefreshState, status: "complete", currentBookId: "", completedAt: new Date().toISOString() };
}

function safeList(value, count = 6, length = 240) {
  return Array.isArray(value)
    ? value.slice(0, count).map((item) => String(item || "").slice(0, length)).filter(Boolean)
    : [];
}

function safeReadingOrder(value) {
  return Array.isArray(value) ? value.slice(0, 6).map((item) => ({
    label: String(item?.label || "").slice(0, 80),
    chapters: String(item?.chapters || "").slice(0, 160),
    reason: String(item?.reason || "").slice(0, 600)
  })).filter((item) => item.chapters && item.reason) : [];
}

function safeCloseReading(value) {
  return Array.isArray(value) ? value.slice(0, 6).map((item) => ({
    chapters: String(item?.chapters || "").slice(0, 160),
    title: String(item?.title || "").slice(0, 120),
    reason: String(item?.reason || "").slice(0, 600)
  })).filter((item) => item.chapters && item.title && item.reason) : [];
}

function dialoguePrompt(book, question) {
  const dialogue = ensureDialogue(book);
  const evidence = book.weread?.evidence || {};
  const history = dialogue.messages
    .filter((message) => message.status !== "failed")
    .slice(-16)
    .map((message) => ({ role: message.role, content: message.content }));
  const evidencePack = {
    book: {
      title: book.title,
      author: book.author,
      intro: evidence.intro || "",
      chapters: (evidence.chapters || []).slice(0, 80)
    },
    readerTask: book.task,
    reviewContext: {
      readStatus: book.readStatus || "reading",
      reflection: book.review || null
    },
    readerEvidence: {
      highlights: (evidence.personalHighlights || []).slice(0, 30),
      thoughts: (evidence.personalThoughts || []).slice(0, 20)
    },
    bookEvidence: {
      popularHighlights: (evidence.popularHighlights || []).slice(0, 20)
    },
    accumulatedProfile: dialogue.profile,
    accumulatedSynthesis: dialogue.synthesis,
    conversation: history
  };
  return `你是“AI 伴读”，按 weread-book-dialogue 的证据规范与用户讨论一本书。

规则：
1. 以证据包中的书籍简介、目录、微信读书划线和读者个人想法为主要来源；不要假装拥有未提供的全书正文。
2. 清楚区分“书中观点”“用户的想法/经历”“AI 的解释或延伸”。如果证据不足，直接说明，并把回答表述为基于目录、划线与既有知识的解释。
3. 回答用户真正的问题，不要只做摘要。可以温和质疑书中的绝对化论断，也不要把书当成医疗或心理治疗建议。
4. 结合完整对话理解上下文，不重复盘问已经知道的事。
4a. 如果 readStatus 是 reviewing，用户已经读过全书，可以讨论全书；优先帮助其回忆校准、观点修正与现实迁移，而不是把回答写成新手摘要。
5. 同时更新对读者的理解和预备地图。profile 与 mapUpdate 必须是截至本轮的“完整最新状态”，不是增量；每个数组最多 6 项，每项简洁、具体、去重。
6. answer 使用自然中文，通常 3—7 个短段落；可以提出至多一个有价值的追问。
7. evidenceNote 用一句话说明本轮主要依据了哪些证据，以及关键限制。
8. note 是用于定位原始对话的单轮索引：title 概括本轮议题；takeaway 用 2—4 句记录本轮新产生的结论；unresolved 写本轮仍未解决的分歧；concepts 最多 5 个关键词。不要简单复制 answer。
9. synthesis 是跨越截至本轮全部对话的 AI 二次沉淀，必须输出“完整最新状态”而非本轮增量：summary 用一段连贯、充分展开的长文字，综合提炼用户真正关心的问题、问题之间的推进关系、理解发生的变化与目前最重要的判断；通常写 300—800 个汉字，不要为了简短退化成一句用户画像，也不要按问答顺序机械复述。recommendations 给出 1—5 条具体、不过度医疗化的阅读或现实观察建议；connections 给出 1—5 条跨概念、跨章节或用户经验之间的关联；openQuestions 保留 1—5 条尚不能草率消解的张力。
10. synthesis.readingPlan 也是截至本轮的完整最新状态。recommendationScore 是 0—100 的“用户 × 本书 × 当前时机”匹配度，不是书籍质量或平台口碑分；scoreReason 要说明为什么此刻值得或不值得读，以及本书不能解决什么。order 给出 2—6 步个性化阅读顺序，每步含阶段标签、真实章节名称或范围、具体理由；不必拘泥目录顺序。closeReading 给出 1—6 个需要细读的章节及理由。只能使用证据包里可核验的目录名称/范围，不得编造章节；若用户已读过，设计聚焦回读而不是强迫从头重读。

本轮用户问题：
${question}

证据包：
${JSON.stringify(evidencePack)}

只输出符合给定 JSON Schema 的对象。`;
}

function runDialogueAgent(book, question, onProgress = () => {}, control = {}) {
  return new Promise((resolvePromise, rejectPromise) => {
    const outputPath = join(DATA_DIR, `agent-${randomUUID()}.json`);
    const args = [
      "exec",
      "--ephemeral",
      "--ignore-rules",
      "--skip-git-repo-check",
      "--sandbox", "read-only",
      "-c", "model_reasoning_effort=\"low\"",
      "-C", process.cwd(),
      "--json",
      "--output-schema", DIALOGUE_SCHEMA_PATH,
      "-o", outputPath,
      "-"
    ];
    const child = spawn(CODEX_CLI, args, {
      stdio: ["pipe", "pipe", "pipe"],
      env: { ...process.env, HOME: process.env.HOME || homedir() }
    });
    control.child = child;
    if (control.stopRequested) child.kill("SIGTERM");
    let stderr = "";
    let stdoutBuffer = "";
    const timer = setTimeout(() => { control.timedOut = true; child.kill("SIGTERM"); }, 300_000);
    child.stdout.on("data", (chunk) => {
      stdoutBuffer += chunk.toString();
      const lines = stdoutBuffer.split("\n"); stdoutBuffer = lines.pop() || "";
      for (const line of lines) {
        try {
          const event = JSON.parse(line);
          if (event.type === "thread.started") onProgress({ step: 1, stage: "已启动本机 Agent", detail: "正在整理你的问题与这本书此前的讨论。" });
          else if (event.type === "turn.started") onProgress({ step: 2, stage: "正在核对书内证据", detail: "正在把问题放回目录、划线与已有阅读证据中。" });
          else if (["item.started", "item.completed"].includes(event.type) && event.item?.type === "reasoning") onProgress({ step: 3, stage: "正在组织回答", detail: "正在区分书中观点、你的处境与 AI 的分析。" });
          else if (["item.started", "item.completed"].includes(event.type) && event.item?.type === "agent_message") onProgress({ step: 4, stage: "正在更新阅读地图", detail: "回答已经成形，正在同步讨论沉淀与个性化阅读路线。" });
        } catch { /* Ignore non-JSON diagnostic lines. */ }
      }
    });
    child.stderr.on("data", (chunk) => {
      stderr = `${stderr}${chunk}`.slice(-12_000);
    });
    child.on("error", (error) => {
      clearTimeout(timer);
      rejectPromise(error);
    });
    child.on("close", async (code, signal) => {
      clearTimeout(timer);
      try {
        if (signal && control.stopRequested) throw new Error("已由你停止本轮回答");
        if (signal) throw new Error("AI 伴读运行超过 5 分钟，已停止本轮任务");
        if (code !== 0) throw new Error(stderr.match(/ERROR:[^\n]*/)?.[0] || "Agent 未能通过本轮结构化输出校验");
        const result = JSON.parse(await readFile(outputPath, "utf8"));
        resolvePromise({
          answer: String(result.answer || "").slice(0, 8000),
          evidenceNote: String(result.evidenceNote || "").slice(0, 800),
          note: {
            title: String(result.note?.title || question).slice(0, 120),
            takeaway: String(result.note?.takeaway || result.answer || "").slice(0, 1800),
            unresolved: String(result.note?.unresolved || "").slice(0, 800),
            concepts: safeList(result.note?.concepts, 5, 80)
          },
          profile: {
            summary: String(result.profile?.summary || "").slice(0, 800),
            coreQuestions: safeList(result.profile?.coreQuestions),
            positions: safeList(result.profile?.positions),
            tensions: safeList(result.profile?.tensions)
          },
          synthesis: {
            summary: String(result.synthesis?.summary || "").slice(0, 3000),
            recommendations: safeList(result.synthesis?.recommendations, 5, 360),
            connections: safeList(result.synthesis?.connections, 5, 360),
            openQuestions: safeList(result.synthesis?.openQuestions, 5, 360),
            readingPlan: {
              recommendationScore: Math.max(0, Math.min(100, Number(result.synthesis?.readingPlan?.recommendationScore || 0))),
              scoreReason: String(result.synthesis?.readingPlan?.scoreReason || "").slice(0, 1200),
              order: safeReadingOrder(result.synthesis?.readingPlan?.order),
              closeReading: safeCloseReading(result.synthesis?.readingPlan?.closeReading)
            }
          },
          mapUpdate: {
            focus: safeList(result.mapUpdate?.focus),
            readingQuestions: safeList(result.mapUpdate?.readingQuestions),
            routeNote: String(result.mapUpdate?.routeNote || "").slice(0, 800)
          }
        });
      } catch (error) {
        rejectPromise(error);
      } finally {
        await unlink(outputPath).catch(() => {});
      }
    });
    child.stdin.end(dialoguePrompt(book, question));
  });
}

async function processDialogueJob(bookId, messageId, content) {
  if (dialogueJobs.has(messageId)) return;
  const job = { messageId, bookId, status: "processing", step: 1, stage: "正在整理问题与上下文", detail: "正在读取这本书的历史对话。", startedAt: new Date().toISOString() };
  dialogueJobs.set(messageId, job);
  const onProgress = (progress) => Object.assign(job, progress);
  try {
    const current = await readStore(); const book = current.books[bookId]; if (!book) throw new Error("找不到这本书");
    const result = await runDialogueAgent(book, content, onProgress, job);
    await updateStore((store) => {
      const targetBook = store.books[bookId]; if (!targetBook) return;
      const dialogue = ensureDialogue(targetBook);
      const userMessage = dialogue.messages.find((message) => message.id === messageId);
      if (userMessage) { userMessage.status = "complete"; userMessage.durationSeconds = Math.round((Date.now() - new Date(job.startedAt).getTime()) / 1000); }
      const assistantMessageId = randomUUID();
      dialogue.messages.push({ id: assistantMessageId, role: "assistant", content: result.answer, evidenceNote: result.evidenceNote, status: "complete", createdAt: new Date().toISOString() });
      dialogue.notes.push({ id: randomUUID(), question: content, title: result.note.title, takeaway: result.note.takeaway, unresolved: result.note.unresolved, concepts: result.note.concepts, evidenceNote: result.evidenceNote, questionMessageId: messageId, answerMessageId: assistantMessageId, createdAt: new Date().toISOString() });
      dialogue.notes = dialogue.notes.slice(-80); dialogue.profile = result.profile; dialogue.synthesis = result.synthesis; dialogue.mapUpdate = result.mapUpdate; dialogue.messages = dialogue.messages.slice(-80); dialogue.updatedAt = new Date().toISOString();
    });
    Object.assign(job, { status: "complete", step: 4, stage: "回答与阅读地图已保存", detail: "本轮讨论已完成。", completedAt: new Date().toISOString() });
  } catch (error) {
    const stopped = Boolean(job.stopRequested);
    const failure = String(error.message || error).slice(0, 800);
    await updateStore((store) => { const dialogue = ensureDialogue(store.books[bookId]); const message = dialogue.messages.find((item) => item.id === messageId); if (message) { message.status = stopped ? "stopped" : "failed"; message.failureReason = failure; message.durationSeconds = Math.round((Date.now() - new Date(job.startedAt).getTime()) / 1000); } }).catch(() => {});
    Object.assign(job, { status: stopped ? "stopped" : "failed", stage: stopped ? "已停止回答" : "本轮未完成", detail: failure, error: failure, completedAt: new Date().toISOString() });
  } finally {
    setTimeout(() => dialogueJobs.delete(messageId), 10 * 60_000);
  }
}

function rebuildDialogueAfterRemoval(dialogue) {
  const notes = dialogue.notes || [];
  const questions = notes.map((note) => String(note.question || "").trim()).filter(Boolean).slice(-6);
  const unresolved = notes.map((note) => String(note.unresolved || "").trim()).filter(Boolean).slice(-6);
  const concepts = [...new Set(notes.flatMap((note) => note.concepts || []))].slice(0, 6);
  dialogue.profile = {
    summary: notes.slice(-4).map((note) => note.takeaway).filter(Boolean).join(" ").slice(0, 800),
    coreQuestions: questions,
    positions: [],
    tensions: unresolved
  };
  dialogue.synthesis = {
    summary: notes.slice(-8).map((note) => note.takeaway).filter(Boolean).join("\n\n").slice(0, 3000),
    recommendations: [],
    connections: concepts.map((concept) => `多轮讨论都触及“${concept}”，可以继续把它作为连接书中概念与个人经验的线索。`),
    openQuestions: unresolved,
    readingPlan: { recommendationScore: 0, scoreReason: "删除或编辑讨论后，个人推荐指数会在下一轮回答中重新生成。", order: [], closeReading: [] }
  };
  dialogue.mapUpdate = { focus: concepts, readingQuestions: unresolved, routeNote: notes.length ? "讨论记录已调整；下一轮回答会据此重新生成完整个性化路线。" : "" };
  dialogue.updatedAt = new Date().toISOString();
}

function removeDialogueTurn(dialogue, messageId) {
  const message = dialogue.messages.find((item) => item.id === messageId);
  if (!message) throw new Error("找不到这条消息");
  const removeIds = new Set([messageId]);
  let removedQuestion = message.role === "user" ? message.content : "";
  if (message.role === "user") {
    const note = dialogue.notes.find((item) => item.questionMessageId === messageId);
    if (note?.answerMessageId) removeIds.add(note.answerMessageId);
    if (!note) {
      const start = dialogue.messages.indexOf(message);
      const followingTurn = [];
      for (const item of dialogue.messages.slice(start + 1)) {
        if (item.role === "user") break;
        followingTurn.push(item);
      }
      const answer = followingTurn.find((item) => item.role === "assistant");
      if (answer?.id) removeIds.add(answer.id);
    }
    dialogue.notes = dialogue.notes.filter((item) => item.questionMessageId !== messageId);
  } else {
    const note = dialogue.notes.find((item) => item.answerMessageId === messageId);
    if (note?.questionMessageId) { removeIds.add(note.questionMessageId); removedQuestion = note.question || ""; }
    dialogue.notes = dialogue.notes.filter((item) => item.answerMessageId !== messageId);
  }
  dialogue.messages = dialogue.messages.filter((item) => !removeIds.has(item.id));
  rebuildDialogueAfterRemoval(dialogue);
  return removedQuestion;
}

function updateStore(mutator) {
  writeQueue = writeQueue.then(async () => {
    const store = await readStore();
    mutator(store);
    store.revision = Number(store.revision || 0) + 1;
    store.updatedAt = new Date().toISOString();
    await atomicWrite(store);
    return store;
  });
  return writeQueue;
}

function json(res, status, payload) {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store"
  });
  res.end(JSON.stringify(payload));
}

async function body(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 1_000_000) throw new Error("请求内容过大");
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
}

const mime = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".svg": "image/svg+xml"
};

async function serveStatic(req, res) {
  const pathname = new URL(req.url, `http://${HOST}:${PORT}`).pathname;
  const requested = pathname === "/" ? "index.html" : pathname.slice(1);
  const safe = normalize(requested).replace(/^(\.\.(\/|\\|$))+/, "");
  const filePath = resolve(ROOT, safe);
  if (!filePath.startsWith(ROOT)) return json(res, 403, { error: "禁止访问" });
  try {
    const statFile = await readFile(filePath);
    res.writeHead(200, {
      "Content-Type": mime[extname(filePath)] || "application/octet-stream",
      "Cache-Control": "no-cache"
    });
    res.end(statFile);
  } catch {
    try {
      createReadStream(join(ROOT, "index.html")).pipe(res);
    } catch {
      json(res, 404, { error: "页面不存在" });
    }
  }
}

const server = createServer(async (req, res) => {
  try {
    if (req.method === "GET" && req.url === "/api/health") {
      return json(res, 200, { ok: true, app: "reading-compass" });
    }
    if (req.method === "GET" && req.url === "/api/store") {
      return json(res, 200, await readStore());
    }
    if (req.method === "POST" && req.url === "/api/weread/search") {
      const payload = await body(req);
      const keyword = String(payload.keyword || "").trim().slice(0, 100);
      if (!keyword) return json(res, 400, { error: "请输入书名" });
      const credentials = await readWereadKey();
      if (!credentials) return json(res, 401, { error: "需要先在书籍页面授权微信读书", needsAuthorization: true });
      const search = await wereadRequest(credentials.apiKey, { api_name: "/store/search", keyword, scope: 10 });
      const store = await readStore();
      const existingBookIds = new Set(Object.values(store.books || {}).map((book) => String(book.weread?.bookId || "")));
      const results = (search.results || []).flatMap((group) => group.books || []).map(safeSearchBook).filter((book) => book.bookId && book.title).slice(0, 15).map((book) => ({ ...book, exists: existingBookIds.has(book.bookId) }));
      return json(res, 200, { results, hasMore: Boolean(search.hasMore) });
    }
    if (req.method === "POST" && req.url === "/api/library/books") {
      const payload = await body(req); const selection = safeSearchBook(payload.book);
      if (!selection.bookId || !selection.title) return json(res, 400, { error: "请选择一个有效的微信读书版本" });
      const bookId = slugForWereadBook(selection.bookId);
      const next = await updateStore((store) => {
        if (Object.values(store.books || {}).some((book) => String(book.weread?.bookId || "") === selection.bookId)) throw new Error("这本书已经在书架中");
        store.books[bookId] = buildBookSkeleton(selection, payload.mode);
      });
      processBookGeneration(bookId).catch(() => {});
      return json(res, 202, next);
    }
    if (req.method === "POST" && req.url === "/api/library/refresh-all") {
      if (fullRefreshState.status === "processing") return json(res, 409, { error: "书架正在刷新中", refresh: fullRefreshState });
      const next = await updateStore((store) => {
        for (const book of Object.values(store.books || {})) {
          book.generation = { status: "queued", stage: "等待按新版结构刷新", startedAt: new Date().toISOString(), completedAt: null, error: "" };
        }
      });
      const bookIds = Object.keys(next.books || {});
      processFullLibraryRefresh(bookIds).catch((error) => { fullRefreshState = { ...fullRefreshState, status: "failed", error: String(error.message || error), completedAt: new Date().toISOString() }; });
      return json(res, 202, { refresh: { ...fullRefreshState, total: bookIds.length }, revision: next.revision });
    }
    if (req.method === "GET" && req.url === "/api/library/refresh-status") {
      const store = await readStore();
      return json(res, 200, { refresh: fullRefreshState, books: Object.fromEntries(Object.entries(store.books || {}).map(([id, book]) => [id, { title: book.title, status: book.generation?.status || "complete", stage: book.generation?.stage || "", error: book.generation?.error || "", dialogueMessages: book.dialogue?.messages?.length || 0, dialogueNotes: book.dialogue?.notes?.length || 0 }])) });
    }
    const libraryBookMatch = req.url.match(/^\/api\/library\/books\/([^/?]+)$/);
    if (libraryBookMatch && req.method === "PATCH") {
      const bookId = decodeURIComponent(libraryBookMatch[1]); const payload = await body(req);
      const next = await updateStore((store) => { const book = store.books[bookId]; if (!book) throw new Error("找不到这本书"); const title = String(payload.title || "").trim().slice(0, 180); if (!title) throw new Error("书名不能为空"); book.title = title; book.readStatus = payload.mode === "reviewing" ? "reviewing" : "reading"; });
      return json(res, 200, next);
    }
    if (libraryBookMatch && req.method === "DELETE") {
      const bookId = decodeURIComponent(libraryBookMatch[1]);
      const next = await updateStore((store) => { if (!store.books[bookId]) throw new Error("找不到这本书"); delete store.books[bookId]; if (store.activeBookId === bookId) store.activeBookId = Object.keys(store.books)[0] || ""; });
      return json(res, 200, next);
    }
    const regenerateMatch = req.url.match(/^\/api\/library\/books\/([^/?]+)\/generate$/);
    if (regenerateMatch && req.method === "POST") {
      const bookId = decodeURIComponent(regenerateMatch[1]);
      const next = await updateStore((store) => { const book = store.books[bookId]; if (!book) throw new Error("找不到这本书"); if (bookGenerationJobs.has(bookId)) throw new Error("这本书正在生成中"); book.generation = { status: "queued", stage: "等待重新生成", startedAt: new Date().toISOString(), completedAt: null, error: "" }; });
      processBookGeneration(bookId).catch(() => {});
      return json(res, 202, next);
    }
    if (req.method === "POST" && req.url === "/api/book/activate") {
      const payload = await body(req);
      const bookId = String(payload.bookId || "");
      const next = await updateStore((store) => {
        if (!store.books[bookId]) throw new Error("找不到这本书");
        store.activeBookId = bookId;
      });
      return json(res, 200, next);
    }
    if (req.method === "POST" && req.url === "/api/book/mode") {
      const payload = await body(req);
      const bookId = String(payload.bookId || "");
      const mode = String(payload.mode || "");
      const next = await updateStore((store) => {
        const book = store.books[bookId];
        if (!book) throw new Error("找不到这本书");
        const allowed = Array.isArray(book.availableModes) ? book.availableModes : [];
        if (!allowed.includes(mode)) throw new Error("这本书不支持该阅读视图");
        book.readStatus = mode;
        if (mode === "reviewing") ensureReview(book);
      });
      return json(res, 200, next);
    }
    if (req.method === "GET" && req.url === "/api/weread/status") {
      const credentials = await readWereadKey();
      return json(res, 200, {
        configured: Boolean(credentials),
        source: credentials?.source || null,
        authorization: "api-key"
      });
    }
    if (req.method === "POST" && req.url === "/api/weread/connect") {
      const payload = await body(req);
      const apiKey = String(payload.apiKey || "").trim();
      if (!/^wrk-[A-Za-z0-9_-]+$/.test(apiKey)) {
        return json(res, 400, { error: "请输入 wrk- 开头的微信读书 API Key" });
      }
      const store = await readStore();
      const book = store.books[store.activeBookId];
      try {
        const probe = await wereadRequest(apiKey, {
          api_name: "/store/search",
          keyword: book?.title || "三体",
          scope: 10
        });
        if (book && !findBookResult(probe, book.title)) {
          return json(res, 400, { error: `授权有效，但没有找到《${book.title}》` });
        }
        await saveWereadKey(apiKey);
        return json(res, 200, { connected: true });
      } catch (error) {
        if (error instanceof WereadUpgradeError) {
          return json(res, 409, { error: error.message, upgradeRequired: true });
        }
        return json(res, 401, { error: `授权验证失败：${error.message}` });
      }
    }
    if (req.method === "POST" && req.url === "/api/weread/sync") {
      const credentials = await readWereadKey();
      if (!credentials) {
        return json(res, 401, {
          error: "需要先授权微信读书",
          needsAuthorization: true,
          authorization: "api-key"
        });
      }
      try {
        const current = await readStore();
        const activeId = current.activeBookId;
        const synced = await syncWereadBook(credentials.apiKey, current.books[activeId]);
        const next = await updateStore((store) => {
          const book = store.books[activeId];
          book.weread = synced;
          book.title = synced.title || book.title;
          book.author = synced.author || book.author;
          book.sourceStatus = synced.isStartReading
            ? `已同步 · 阅读进度 ${synced.progress}%`
            : "已核验版本 · 微信读书无阅读记录";
          book.sourceNote = synced.isStartReading
            ? `已读取微信读书书籍信息、${synced.chapterCount} 个目录条目、个人划线与想法数量。`
            : `已读取微信读书版本、${synced.chapterCount} 个目录条目与公开热门划线；你的阅读发生在其他地方。`;
        });
        return json(res, 200, next);
      } catch (error) {
        if (error instanceof WereadUpgradeError) {
          return json(res, 409, { error: error.message, upgradeRequired: true });
        }
        return json(res, 502, { error: `读取微信读书失败：${error.message}` });
      }
    }
    if (req.method === "POST" && req.url === "/api/task") {
      const payload = await body(req);
      const fields = ["mode", "motivation", "priorKnowledge", "outcome"];
      if (!payload.bookId || !Array.isArray(payload.questions)) {
        return json(res, 400, { error: "阅读任务数据不完整" });
      }
      const next = await updateStore((store) => {
        const book = store.books[payload.bookId];
        if (!book) throw new Error("找不到这本书");
        for (const field of fields) book.task[field] = String(payload[field] || "").slice(0, 1200);
        book.task.questions = payload.questions.slice(0, 5).map((item) => String(item).slice(0, 400));
      });
      return json(res, 200, next);
    }
    if (req.method === "POST" && req.url === "/api/review") {
      const payload = await body(req);
      const bookId = String(payload.bookId || "");
      const fields = ["recall", "lingeringScene", "thenVsNow", "currentSituation"];
      const next = await updateStore((store) => {
        const book = store.books[bookId];
        if (!book) throw new Error("找不到这本书");
        const review = ensureReview(book);
        for (const field of fields) review[field] = String(payload[field] || "").slice(0, 2400);
        review.updatedAt = new Date().toISOString();
      });
      return json(res, 200, next);
    }
    if (req.method === "POST" && req.url === "/api/review/reset") {
      const payload = await body(req);
      const bookId = String(payload.bookId || "");
      const next = await updateStore((store) => {
        const book = store.books[bookId];
        if (!book) throw new Error("找不到这本书");
        book.review = { recall: "", lingeringScene: "", thenVsNow: "", currentSituation: "", updatedAt: null };
      });
      return json(res, 200, next);
    }
    if (req.method === "POST" && req.url === "/api/dialogue/start") {
      const payload = await body(req); const bookId = String(payload.bookId || ""); const content = String(payload.content || "").trim().slice(0, 4000); const replaceMessageId = String(payload.replaceMessageId || "");
      if (!bookId || !content) return json(res, 400, { error: "请先写下你想讨论的问题" });
      if ([...dialogueJobs.values()].some((job) => job.bookId === bookId && job.status === "processing")) return json(res, 409, { error: "这本书已有一个问题正在处理中" });
      const messageId = randomUUID();
      await updateStore((store) => { const book = store.books[bookId]; if (!book) throw new Error("找不到这本书"); const dialogue = ensureDialogue(book); if (replaceMessageId) removeDialogueTurn(dialogue, replaceMessageId); dialogue.messages.push({ id: messageId, role: "user", content, status: "thinking", createdAt: new Date().toISOString(), replacesMessageId: replaceMessageId || undefined }); dialogue.messages = dialogue.messages.slice(-80); dialogue.updatedAt = new Date().toISOString(); });
      processDialogueJob(bookId, messageId, content).catch(() => {});
      return json(res, 202, { messageId, status: "processing" });
    }
    if (req.method === "GET" && req.url.startsWith("/api/dialogue/status")) {
      const messageId = new URL(req.url, `http://${HOST}:${PORT}`).searchParams.get("messageId") || "";
      const job = dialogueJobs.get(messageId);
      if (job) {
        const { child, stopRequested, timedOut, ...publicJob } = job;
        return json(res, 200, { ...publicJob, elapsedSeconds: Math.max(0, Math.floor((Date.now() - new Date(job.startedAt).getTime()) / 1000)) });
      }
      const store = await readStore();
      for (const book of Object.values(store.books || {})) {
        const message = book.dialogue?.messages?.find((item) => item.id === messageId);
        if (!message) continue;
        if (message.status === "thinking") {
          const failureReason = "本机服务曾中断，这轮任务无法继续；你的问题已保留，可以重新发送。";
          await updateStore((nextStore) => {
            const pending = nextStore.books?.[book.id]?.dialogue?.messages?.find((item) => item.id === messageId);
            if (pending?.status === "thinking") { pending.status = "failed"; pending.failureReason = failureReason; }
          });
          return json(res, 200, { messageId, bookId: book.id, status: "failed", step: 1, stage: "本轮未完成", detail: failureReason, error: failureReason, elapsedSeconds: Math.max(0, Math.floor((Date.now() - new Date(message.createdAt).getTime()) / 1000)) });
        }
        return json(res, 200, { messageId, bookId: book.id, status: message.status === "thinking" ? "processing" : message.status, step: message.status === "complete" ? 4 : 1, stage: message.status === "failed" ? "本轮未完成" : message.status === "stopped" ? "已停止回答" : message.status === "complete" ? "回答已保存" : "正在恢复任务状态", detail: message.failureReason || "正在等待本机 Agent。", error: message.failureReason || "", elapsedSeconds: Math.max(0, Math.floor((Date.now() - new Date(message.createdAt).getTime()) / 1000)) });
      }
      return json(res, 404, { error: "找不到这轮对话" });
    }
    if (req.method === "POST" && req.url === "/api/dialogue/stop") {
      const payload = await body(req); const messageId = String(payload.messageId || ""); const job = dialogueJobs.get(messageId);
      if (!job || job.status !== "processing") return json(res, 409, { error: "这轮回答已经结束或无法停止" });
      job.stopRequested = true; job.stage = "正在停止回答"; job.detail = "正在安全终止本机 Agent，并保留你的问题。"; job.child?.kill("SIGTERM");
      return json(res, 202, { messageId, status: "stopping" });
    }
    const dialogueMessageMatch = req.url.match(/^\/api\/dialogue\/messages\/([^/?]+)$/);
    if (dialogueMessageMatch && req.method === "DELETE") {
      const messageId = decodeURIComponent(dialogueMessageMatch[1]);
      const activeJob = dialogueJobs.get(messageId);
      if (activeJob?.status === "processing") return json(res, 409, { error: "请先停止这轮回答，再删除问题" });
      const next = await updateStore((store) => {
        let found = false;
        for (const book of Object.values(store.books || {})) {
          const dialogue = ensureDialogue(book);
          if (!dialogue.messages.some((item) => item.id === messageId)) continue;
          if ([...dialogueJobs.values()].some((job) => job.bookId === book.id && job.status === "processing")) throw new Error("请先停止当前回答，再调整这本书的历史问题");
          removeDialogueTurn(dialogue, messageId); found = true; break;
        }
        if (!found) throw new Error("找不到这条消息");
      });
      return json(res, 200, next);
    }
    if (req.method === "POST" && req.url === "/api/dialogue/message") {
      const payload = await body(req);
      const bookId = String(payload.bookId || "");
      const content = String(payload.content || "").trim().slice(0, 4000);
      if (!bookId || !content) return json(res, 400, { error: "请先写下你想讨论的问题" });
      const messageId = randomUUID();
      const started = await updateStore((store) => {
        const book = store.books[bookId];
        if (!book) throw new Error("找不到这本书");
        const dialogue = ensureDialogue(book);
        dialogue.messages.push({
          id: messageId,
          role: "user",
          content,
          status: "thinking",
          createdAt: new Date().toISOString()
        });
        dialogue.messages = dialogue.messages.slice(-80);
        dialogue.updatedAt = new Date().toISOString();
      });
      try {
        const result = await runDialogueAgent(started.books[bookId], content);
        const next = await updateStore((store) => {
          const book = store.books[bookId];
          const dialogue = ensureDialogue(book);
          const userMessage = dialogue.messages.find((message) => message.id === messageId);
          if (userMessage) userMessage.status = "complete";
          const assistantMessageId = randomUUID();
          dialogue.messages.push({
            id: assistantMessageId,
            role: "assistant",
            content: result.answer,
            evidenceNote: result.evidenceNote,
            status: "complete",
            createdAt: new Date().toISOString()
          });
          dialogue.notes.push({
            id: randomUUID(),
            question: content,
            title: result.note.title,
            takeaway: result.note.takeaway,
            unresolved: result.note.unresolved,
            concepts: result.note.concepts,
            evidenceNote: result.evidenceNote,
            questionMessageId: messageId,
            answerMessageId: assistantMessageId,
            createdAt: new Date().toISOString()
          });
          dialogue.notes = dialogue.notes.slice(-80);
          dialogue.profile = result.profile;
          dialogue.synthesis = result.synthesis;
          dialogue.mapUpdate = result.mapUpdate;
          dialogue.messages = dialogue.messages.slice(-80);
          dialogue.updatedAt = new Date().toISOString();
        });
        return json(res, 200, next);
      } catch (error) {
        await updateStore((store) => {
          const dialogue = ensureDialogue(store.books[bookId]);
          const userMessage = dialogue.messages.find((message) => message.id === messageId);
          if (userMessage) userMessage.status = "failed";
        });
        return json(res, 502, { error: error.message || "AI 伴读暂时无法回答，请稍后重试" });
      }
    }
    if (req.method === "POST" && req.url === "/api/migrate") {
      const payload = await body(req);
      const next = await updateStore((store) => {
        const legacy = payload?.book?.task;
        const book = store.books[store.activeBookId];
        if (!legacy || !book) return;
        book.task = { ...book.task, ...legacy };
      });
      return json(res, 200, next);
    }
    if (req.method === "POST" && req.url === "/api/open-external") {
      const payload = await body(req);
      let parsed;
      try {
        parsed = new URL(payload.url);
      } catch {
        return json(res, 400, { error: "链接无效" });
      }
      if (!["http:", "https:"].includes(parsed.protocol)) {
        return json(res, 400, { error: "只允许打开 http 或 https 链接" });
      }
      const child = spawn("/usr/bin/open", [parsed.toString()], {
        detached: true,
        stdio: "ignore"
      });
      child.unref();
      return json(res, 200, { ok: true });
    }
    return serveStatic(req, res);
  } catch (error) {
    return json(res, 500, { error: error.message || "服务器错误" });
  }
});

await ensureStore();
server.listen(PORT, HOST, () => {
  console.log(`Reading Compass listening on http://${HOST}:${PORT}`);
  console.log(`Data: ${STORE_PATH}`);
});
