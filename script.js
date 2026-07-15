const STORAGE_KEY = "personal-vault-notes";
const SETTINGS_KEY = "personal-vault-settings";
const COMPLETED_COUNT_KEY = "personal-vault-completed-count";
const DEFAULT_SETTINGS = {
  autoTitle: true,
  titleMode: "local",
};
const CATEGORY_LABELS = {
  diary: "日记",
  idea: "想法",
  poem: "诗集",
  other: "其他",
};

const noteList = document.querySelector("#noteList");
const noteTitle = document.querySelector("#noteTitle");
const noteBody = document.querySelector("#noteBody");
const noteCategory = document.querySelector("#noteCategory");
const noteDate = document.querySelector("#noteDate");
const wordCount = document.querySelector("#wordCount");
const vaultStatus = document.querySelector("#vaultStatus");
const categoryButtons = document.querySelectorAll("[data-category]");
const toggleFiltersButton = document.querySelector("#toggleFilters");
const filterPanel = document.querySelector("#filterPanel");
const monthFilter = document.querySelector("#monthFilter");
const categoryFilter = document.querySelector("#categoryFilter");
const wordFilter = document.querySelector("#wordFilter");
const clearFiltersButton = document.querySelector("#clearFilters");
const installAppButton = document.querySelector("#installApp");
const toggleSettingsButton = document.querySelector("#toggleSettings");
const settingsPanel = document.querySelector("#settingsPanel");
const autoTitleEnabled = document.querySelector("#autoTitleEnabled");
const titleMode = document.querySelector("#titleMode");
const connectFolderButton = document.querySelector("#connectFolder");
const exportNoteButton = document.querySelector("#exportNote");
const importMarkdownInput = document.querySelector("#importMarkdown");
const deleteNoteButton = document.querySelector("#deleteNote");
const completeNoteButton = document.querySelector("#completeNote");
const completedCounter = document.querySelector("#completedCounter");
const template = document.querySelector("#noteTemplate");

let notes = loadNotes();
let settings = loadSettings();
let activeId = notes[0]?.id || null;
let completedCount = loadCompletedCount();
let folderHandle = null;
let saveTimer = null;
let installPrompt = null;
let filters = {
  month: "all",
  category: "all",
  words: "all",
};

function loadNotes() {
  const oldEntries = JSON.parse(localStorage.getItem("idea-log-entries") || "[]");
  const savedNotes = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");

  if (savedNotes.length > 0) {
    return savedNotes.map((note) => ({
      ...note,
      titleEdited: note.titleEdited ?? Boolean(note.title),
      completed: note.completed ?? false,
    }));
  }

  if (oldEntries.length > 0) {
    return oldEntries.map((entry) => ({
      id: entry.id,
      title: makeTitle(entry.text, entry.category),
      titleEdited: false,
      body: entry.text,
      category: entry.category || "other",
      createdAt: entry.date,
      updatedAt: entry.date,
      completed: false,
    }));
  }

  return [];
}

function saveNotes() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(notes));
}

function loadCompletedCount() {
  const stored = Number(localStorage.getItem(COMPLETED_COUNT_KEY));
  return Number.isFinite(stored) && stored > 0 ? stored : 0;
}

function saveCompletedCount() {
  localStorage.setItem(COMPLETED_COUNT_KEY, String(completedCount));
}

function renderCompletedCounter() {
  completedCounter.textContent = `已完成 ${completedCount} 条`;
}

function loadSettings() {
  try {
    return { ...DEFAULT_SETTINGS, ...JSON.parse(localStorage.getItem(SETTINGS_KEY)) };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

function saveSettings() {
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
}

function formatDate(value) {
  return new Intl.DateTimeFormat("zh-CN", {
    year: "numeric",
    month: "long",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(value));
}

function formatMonth(value) {
  return new Intl.DateTimeFormat("zh-CN", {
    year: "numeric",
    month: "long",
  }).format(new Date(value));
}

function getMonthKey(value) {
  return value.slice(0, 7);
}

function countWords(text) {
  const chineseCharacters = text.match(/[\u4e00-\u9fff]/g) || [];
  const otherWords =
    text
      .replace(/[\u4e00-\u9fff]/g, " ")
      .trim()
      .match(/[A-Za-z0-9]+(?:[-'][A-Za-z0-9]+)*/g) || [];

  return chineseCharacters.length + otherWords.length;
}

function makeTitle(text, category) {
  return generateTitleLocal(text) || CATEGORY_LABELS[category || "other"];
}

function getDisplayTitle(note) {
  return note.title || generateTitle(note.body) || "未命名笔记";
}

function normalizeTitle(title) {
  return title.replace(/^#+\s*/, "").replace(/[。！？.!?，,；;：:]+$/g, "").trim();
}

function extractChineseTerms(content) {
  const stopWords = new Set([
    "因为",
    "所以",
    "然后",
    "但是",
    "如果",
    "可以",
    "这个",
    "那个",
    "一个",
    "一些",
    "自己",
    "今天",
    "未来",
    "可能",
    "帮助",
    "整理",
    "想法",
    "拥有",
    "大量",
    "充分",
    "利用",
    "开发者",
    "为什么",
  ]);
  const matches = content.match(/[\u4e00-\u9fffA-Za-z0-9]{2,}/g) || [];
  const terms = [];

  matches.forEach((match) => {
    const chunks = match.match(/[A-Za-z0-9]+|[\u4e00-\u9fff]{2,6}/g) || [];
    chunks.forEach((chunk) => {
      if (!stopWords.has(chunk) && chunk.length >= 2) {
        terms.push(chunk);
      }
    });
  });

  return terms;
}

function scoreTerms(terms, content) {
  const scores = new Map();
  terms.forEach((term, index) => {
    const current = scores.get(term) || 0;
    const frequency = content.split(term).length - 1;
    const earlyBonus = Math.max(0, 12 - index) / 12;
    const latinBonus = /^[A-Za-z0-9]+$/.test(term) ? 1.2 : 1;
    scores.set(term, current + frequency * 2 * latinBonus + earlyBonus);
  });

  return [...scores.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([term]) => term);
}

function compactTitle(title) {
  const cleanTitle = normalizeTitle(title).replace(/\s+/g, " ");

  if (/^[\u4e00-\u9fffA-Za-z0-9\s]+$/.test(cleanTitle) && cleanTitle.length <= 18) {
    return cleanTitle;
  }

  return cleanTitle.slice(0, 18);
}

function generateTitleLocal(content) {
  const cleanContent = content.trim().replace(/\s+/g, " ");

  if (!cleanContent) {
    return "";
  }

  const firstHeading = cleanContent.match(/^#\s+(.+)$/m);
  if (firstHeading) {
    return compactTitle(firstHeading[1]);
  }

  const sentences = cleanContent.split(/[。！？.!?\n]/).map((item) => item.trim()).filter(Boolean);
  const leadSentence = sentences[0] || cleanContent;
  const terms = scoreTerms(extractChineseTerms(cleanContent), cleanContent);
  const [primary, secondary, tertiary] = terms;

  if (!primary) {
    return compactTitle(leadSentence);
  }

  if (/为什么|原因|因为|原理|适合/.test(cleanContent)) {
    return compactTitle(`${primary} 与 ${secondary || "核心"}原理`);
  }

  if (/未来|趋势|可能|将会|以后/.test(cleanContent)) {
    return compactTitle(`${primary}${secondary ? secondary : ""}的未来`);
  }

  if (/如何|怎么|方法|步骤|实现/.test(cleanContent)) {
    return compactTitle(`${primary}${secondary ? secondary : ""}方法`);
  }

  if (/对比|区别|不同|差异/.test(cleanContent)) {
    return compactTitle(`${primary}与${secondary || tertiary || "相关概念"}对比`);
  }

  const meaningfulLead = leadSentence.match(/[\u4e00-\u9fffA-Za-z0-9][^，,。！？.!?]{4,18}/)?.[0];
  if (meaningfulLead && meaningfulLead.length <= 15) {
    return compactTitle(meaningfulLead);
  }

  return compactTitle([primary, secondary, tertiary].filter(Boolean).slice(0, 2).join("与"));
}

function generateTitleAI(content) {
  return generateTitleLocal(content);
}

function generateTitle(content) {
  if (!settings.autoTitle) {
    return "";
  }

  if (settings.titleMode === "ai") {
    return generateTitleAI(content);
  }

  return generateTitleLocal(content);
}

function slugify(value) {
  return value
    .trim()
    .replace(/[\\/:*?"<>|#%{}^~[\]`]/g, "")
    .replace(/\s+/g, "-")
    .slice(0, 48) || "untitled";
}

function noteToMarkdown(note) {
  const title = getDisplayTitle(note);
  return `---
id: ${note.id}
title: ${title}
category: ${note.category}
createdAt: ${note.createdAt}
updatedAt: ${note.updatedAt}
---

# ${title}

${note.body}
`;
}

function parseMarkdown(fileName, text) {
  const frontMatter = text.match(/^---\n([\s\S]*?)\n---\n?/);
  const metadata = {};
  let body = text;

  if (frontMatter) {
    frontMatter[1].split("\n").forEach((line) => {
      const [key, ...rest] = line.split(":");
      metadata[key.trim()] = rest.join(":").trim();
    });
    body = text.slice(frontMatter[0].length);
  }

  const heading = body.match(/^#\s+(.+)$/m);
  return {
    id: metadata.id || crypto.randomUUID(),
    title: metadata.title || heading?.[1] || fileName.replace(/\.(md|markdown)$/i, ""),
    titleEdited: Boolean(metadata.title || heading?.[1]),
    category: CATEGORY_LABELS[metadata.category] ? metadata.category : "other",
    createdAt: metadata.createdAt || new Date().toISOString(),
    updatedAt: metadata.updatedAt || new Date().toISOString(),
    body: body.replace(/^#\s+.+\n+/, "").trim(),
  };
}

function getActiveNote() {
  return notes.find((note) => note.id === activeId) || null;
}

function getFilteredNotes() {
  return notes.filter((note) => {
    const monthMatches = filters.month === "all" || getMonthKey(note.createdAt) === filters.month;
    const categoryMatches = filters.category === "all" || note.category === filters.category;

    if (!monthMatches || !categoryMatches) {
      return false;
    }

    if (filters.words === "all") {
      return true;
    }

    const [min, max] = filters.words.split("-").map(Number);
    const words = countWords(note.body);
    return words >= min && words <= max;
  });
}

function syncMonthOptions() {
  const selectedMonth = monthFilter.value;
  const months = [...new Set(notes.map((note) => getMonthKey(note.createdAt)))].sort().reverse();

  monthFilter.replaceChildren(new Option("全部月份", "all"));
  months.forEach((month) => {
    monthFilter.append(new Option(formatMonth(`${month}-01T00:00:00`), month));
  });

  monthFilter.value = months.includes(selectedMonth) ? selectedMonth : "all";
  filters.month = monthFilter.value;
}

function clearActiveFilters() {
  filters = { month: "all", category: "all", words: "all" };
  monthFilter.value = "all";
  categoryFilter.value = "all";
  wordFilter.value = "all";
}

function createNote(category = "other") {
  const now = new Date().toISOString();
  const note = {
    id: crypto.randomUUID(),
    title: "",
    titleEdited: false,
    body: "",
    category,
    createdAt: now,
    updatedAt: now,
    completed: false,
  };

  notes = [note, ...notes];
  activeId = note.id;
  saveNotes();
  clearActiveFilters();
  syncMonthOptions();
  render();
  noteBody.focus();
  saveNoteToFolder(note);
}

function updateActiveNote(fields) {
  const now = new Date().toISOString();
  notes = notes.map((note) => {
    if (note.id !== activeId) {
      return note;
    }

    const nextNote = { ...note, ...fields, updatedAt: now };
    if ("body" in fields && !nextNote.titleEdited) {
      nextNote.title = generateTitle(nextNote.body);
    }

    return nextNote;
  });
  saveNotes();
  renderList();
  renderEditorFacts();
  queueFolderSave();
}

function deleteNote(id) {
  if (!id) {
    return;
  }

  const note = notes.find((item) => item.id === id);
  if (!note) {
    return;
  }

  const confirmed = window.confirm(`确定删除「${getDisplayTitle(note)}」吗？此操作无法撤销。`);
  if (!confirmed) {
    return;
  }

  notes = notes.filter((item) => item.id !== id);

  if (activeId === id) {
    activeId = notes[0]?.id || null;
  }

  saveNotes();
  syncMonthOptions();
  render();
}

function deleteActiveNote() {
  deleteNote(activeId);
}

function markNoteCompleted(id) {
  if (!id) {
    return;
  }

  const note = notes.find((item) => item.id === id);
  if (!note) {
    return;
  }

  const wasAlreadyCompleted = Boolean(note.completed);
  const now = new Date().toISOString();
  const updatedNote = { ...note, completed: true, updatedAt: now };

  notes = notes.map((item) => (item.id === id ? updatedNote : item));
  saveNotes();

  if (!wasAlreadyCompleted) {
    completedCount += 1;
    saveCompletedCount();
    renderCompletedCounter();
  }

  saveNoteToFolder(updatedNote);

  // Send the entry off to the list on the left and reset the workspace
  // to its initial empty state, ready for the next entry.
  if (activeId === id) {
    activeId = null;
  }

  syncMonthOptions();
  render();
}

function renderList() {
  noteList.replaceChildren();
  const visibleNotes = getFilteredNotes();

  if (notes.length === 0) {
    const empty = document.createElement("p");
    empty.className = "empty-state";
    empty.textContent = "点右上角图标，新建第一条笔记。";
    noteList.append(empty);
    return;
  }

  if (visibleNotes.length === 0) {
    const empty = document.createElement("p");
    empty.className = "empty-state";
    empty.textContent = "没有符合筛选的笔记。";
    noteList.append(empty);
    return;
  }

  visibleNotes.forEach((note) => {
    const node = template.content.firstElementChild.cloneNode(true);
    node.classList.toggle("is-active", note.id === activeId);
    node.classList.toggle("is-completed", Boolean(note.completed));
    node.querySelector(".note-item-title").textContent = getDisplayTitle(note);
    node.querySelector(".note-item-meta").textContent =
      `${CATEGORY_LABELS[note.category]} · ${countWords(note.body)} 字${note.completed ? " · 已完成" : ""}`;

    node.querySelector(".note-item-main").addEventListener("click", () => {
      activeId = note.id;
      render();
    });

    node.querySelector(".note-delete-button").addEventListener("click", (event) => {
      event.stopPropagation();
      deleteNote(note.id);
    });

    noteList.append(node);
  });
}

function renderEditorFacts() {
  const note = getActiveNote();

  if (!note) {
    noteTitle.value = "";
    noteBody.value = "";
    noteTitle.disabled = true;
    noteBody.disabled = true;
    noteCategory.textContent = "无笔记";
    noteDate.textContent = "";
    wordCount.textContent = "0 字";
    completeNoteButton.disabled = true;
    return;
  }

  noteTitle.disabled = false;
  noteBody.disabled = false;
  noteCategory.textContent = CATEGORY_LABELS[note.category];
  noteDate.textContent = formatDate(note.createdAt);
  wordCount.textContent = `${countWords(note.body)} 字`;
  completeNoteButton.disabled = false;
}

function renderEditor() {
  const note = getActiveNote();
  renderEditorFacts();

  if (!note) {
    return;
  }

  noteTitle.value = note.title || generateTitle(note.body);
  noteBody.value = note.body;
}

function render() {
  renderList();
  renderEditor();
}

async function connectFolder() {
  if (!("showDirectoryPicker" in window)) {
    vaultStatus.textContent = "当前浏览器不能直接连接文件夹，请用导入/导出 Markdown。";
    return;
  }

  folderHandle = await window.showDirectoryPicker({ mode: "readwrite" });
  vaultStatus.textContent = "已连接文件夹，之后会同步写入 Markdown 文件";
  await Promise.all(notes.map(saveNoteToFolder));
}

async function saveNoteToFolder(note) {
  if (!folderHandle) {
    return;
  }

  const fileName = `${note.createdAt.slice(0, 10)}-${slugify(getDisplayTitle(note))}-${note.id.slice(0, 8)}.md`;
  const fileHandle = await folderHandle.getFileHandle(fileName, { create: true });
  const writable = await fileHandle.createWritable();
  await writable.write(noteToMarkdown(note));
  await writable.close();
}

function queueFolderSave() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    const note = getActiveNote();
    if (note) {
      saveNoteToFolder(note);
    }
  }, 450);
}

function downloadMarkdown(note) {
  if (!note) {
    return;
  }

  const blob = new Blob([noteToMarkdown(note)], { type: "text/markdown;charset=utf-8" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = `${note.createdAt.slice(0, 10)}-${slugify(getDisplayTitle(note))}.md`;
  link.click();
  URL.revokeObjectURL(link.href);
}

async function importMarkdown(files) {
  const imported = await Promise.all(
    [...files].map(async (file) => parseMarkdown(file.name, await file.text())),
  );

  const existingIds = new Set(notes.map((note) => note.id));
  const merged = imported.map((note) =>
    existingIds.has(note.id) ? { ...note, id: crypto.randomUUID() } : note,
  );

  notes = [...merged, ...notes];
  activeId = merged[0]?.id || activeId;
  saveNotes();
  syncMonthOptions();
  render();
}

categoryButtons.forEach((button) => {
  button.addEventListener("click", () => createNote(button.dataset.category));
});

toggleFiltersButton.addEventListener("click", () => {
  const isOpen = filterPanel.hidden;
  filterPanel.hidden = !isOpen;
  toggleFiltersButton.classList.toggle("is-active", isOpen);
  toggleFiltersButton.setAttribute("aria-expanded", String(isOpen));
});

monthFilter.addEventListener("change", () => {
  filters.month = monthFilter.value;
  renderList();
});

categoryFilter.addEventListener("change", () => {
  filters.category = categoryFilter.value;
  renderList();
});

wordFilter.addEventListener("change", () => {
  filters.words = wordFilter.value;
  renderList();
});

clearFiltersButton.addEventListener("click", () => {
  clearActiveFilters();
  renderList();
});

toggleSettingsButton.addEventListener("click", () => {
  const isOpen = settingsPanel.hidden;
  settingsPanel.hidden = !isOpen;
  toggleSettingsButton.setAttribute("aria-expanded", String(isOpen));
});

autoTitleEnabled.addEventListener("change", () => {
  settings.autoTitle = autoTitleEnabled.checked;
  saveSettings();
});

titleMode.addEventListener("change", () => {
  settings.titleMode = titleMode.value;
  saveSettings();
});

noteTitle.addEventListener("input", () => {
  updateActiveNote({
    title: noteTitle.value.trim(),
    titleEdited: noteTitle.value.trim().length > 0,
  });
});
noteBody.addEventListener("input", () => updateActiveNote({ body: noteBody.value }));
deleteNoteButton.addEventListener("click", deleteActiveNote);

completeNoteButton.addEventListener("click", () => {
  if (!activeId) {
    return;
  }

  markNoteCompleted(activeId);
  vaultStatus.textContent = "已完成 ✓ 已移入左侧列表";
});
connectFolderButton.addEventListener("click", connectFolder);
exportNoteButton.addEventListener("click", () => downloadMarkdown(getActiveNote()));
importMarkdownInput.addEventListener("change", () => importMarkdown(importMarkdownInput.files));

window.addEventListener("beforeinstallprompt", (event) => {
  event.preventDefault();
  installPrompt = event;
  installAppButton.hidden = false;
});

installAppButton.addEventListener("click", async () => {
  if (!installPrompt) {
    return;
  }

  installPrompt.prompt();
  await installPrompt.userChoice;
  installPrompt = null;
  installAppButton.hidden = true;
});

window.addEventListener("appinstalled", () => {
  installPrompt = null;
  installAppButton.hidden = true;
  vaultStatus.textContent = "已作为独立应用安装";
});

if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("service-worker.js");
}

autoTitleEnabled.checked = settings.autoTitle;
titleMode.value = settings.titleMode;
syncMonthOptions();
renderCompletedCounter();
render();

const action = new URLSearchParams(window.location.search).get("action");
if (action === "new-idea" || action === "new-diary") {
  createNote(action === "new-idea" ? "idea" : "diary");
  window.history.replaceState({}, "", window.location.pathname);
}
