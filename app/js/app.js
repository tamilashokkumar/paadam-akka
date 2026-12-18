import {
  addActivityLog,
  deleteChapterFile,
  listChapterFiles,
  loadState,
  saveChapterFile,
  saveState,
} from "./storage.js";
import { compressImageFile, formatBytes, readChapterFile } from "./pdf-utils.js";
import {
  demoCheckAnswer,
  demoDictationCheck,
  demoDictationGenerate,
  demoDoubt,
  demoQuiz,
} from "./demo-fallback.js";
import { PROVIDER_PRESETS, callDirectAi } from "./direct-ai.js";

// App State
const state = loadState();
let currentSubject = "science";
let currentStyle = "explain";
let workerAvailable = false;
let serverConfigured = false;
let apiConfigured = false;
let pinRequired = false;
let doubtAttachments = [];
let checkAttachments = [];
let dictAttachments = [];
let chatHistory = [];
let currentDictation = { items: [], speechLang: "en-IN", revealed: false };
let savedFilesCache = [];

// DOM Helper
const $ = (id) => document.getElementById(id);

function escapeHtml(text) {
  return String(text ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

// Safely render **bold** English keywords and line breaks after escaping HTML
function formatRich(text) {
  return escapeHtml(text)
    .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
    .replace(/\n{2,}/g, "</p><p>")
    .replace(/\n/g, "<br>");
}

let toastTimer = null;
function showToast(msg, durationMs = 3400) {
  const el = $("toast");
  el.textContent = msg;
  el.classList.remove("hidden");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.add("hidden"), durationMs);
}

let loadingTimer = null;
let loadingSeconds = 0;
function setLoading(isLoading, text = "Akka yosichittu irukkaanga ma...") {
  clearInterval(loadingTimer);
  loadingTimer = null;
  if (isLoading) {
    loadingSeconds = 0;
    $("loadingText").textContent = text;
    loadingTimer = setInterval(() => {
      loadingSeconds += 1;
      $("loadingText").textContent = `${text} (${loadingSeconds}s)`;
    }, 1000);
  }
  $("loadingBox").classList.toggle("hidden", !isLoading);
  document.querySelectorAll("button[data-action-lock], #doubtSendBtn, #checkSendBtn, #dictGenerateBtn, #dictCheckBtn, #quizGenerateBtn").forEach((btn) => {
    btn.disabled = isLoading;
  });
}

// Speech Synthesis (uses hidden clean Tamil script for explanations, en-IN for English dictation)
function speakText(text, lang = "ta-IN", rateOverride = null) {
  if (!("speechSynthesis" in window)) {
    showToast("Indha browser-la voice reading support illa ma.", 4200);
    return;
  }
  const doSpeak = () => {
    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = lang;
    utter.rate = rateOverride ?? (Number(state.settings.speechRate) || 0.92);
    utter.pitch = 1.03;
    const voices = window.speechSynthesis.getVoices();
    const exact = voices.find((v) => v.lang.toLowerCase() === lang.toLowerCase());
    const prefix = voices.find((v) => v.lang.toLowerCase().startsWith(lang.slice(0, 2).toLowerCase()));
    if (exact || prefix) {
      utter.voice = exact || prefix;
    }
    utter.onerror = (ev) => {
      if (ev.error !== "interrupted" && ev.error !== "canceled") {
        showToast(`Voice play aagala (${ev.error || "unavailable"}). Browser sound/Tamil voice check pannu.`, 4500);
      }
    };
    window.speechSynthesis.speak(utter);
  };
  if (window.speechSynthesis.speaking || window.speechSynthesis.pending) {
    window.speechSynthesis.cancel();
    setTimeout(doSpeak, 60);
  } else {
    doSpeak();
  }
}

// Speech Recognition (Mic voice input)
let activeRecognition = null;
let activeMicBtn = null;

function resetMicButton(btn = activeMicBtn) {
  if (btn) {
    btn.classList.remove("listening");
    btn.textContent = "Speak";
  }
  activeRecognition = null;
  activeMicBtn = null;
}

function describeMicError(code) {
  switch (code) {
    case "not-allowed":
    case "service-not-allowed":
      return "Mic permission blocked! Browser/preview mic allow pannu, illa keyboard mic icon use pannu ma.";
    case "audio-capture":
      return "Microphone kandupidikka mudiyala ma. Device mic check pannu.";
    case "network":
      return "Indha preview window-la live Speech API unavailable (network). Android Chrome (HTTPS) illa keyboard mic-la smooth-aa work aagum!";
    case "no-speech":
      return "Oru sathamum kekkala ma. Konjam pakkathula pesi thiruppi Speak tap pannu.";
    case "language-not-supported":
      return "Indha device-la selected language mic support illa. Keyboard mic try pannu ma.";
    case "aborted":
      return "";
    default:
      return `Mic stop aayiduchu (${code || "unknown"}). Android Chrome illa keyboard mic try pannu ma.`;
  }
}

function toggleMic(targetInputId, buttonEl, lang = "en-IN") {
  const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SpeechRec) {
    showToast("Indha browser-la mic typing illa — Android Chrome use pannunga ma.", 4500);
    return;
  }
  if (!window.isSecureContext) {
    showToast("Mic-ku HTTPS thevai ma! Cloudflare deploy URL open pannunga, illa keyboard mic use pannunga.", 4800);
    return;
  }
  if (activeRecognition) {
    const sameBtn = activeMicBtn === buttonEl;
    try {
      activeRecognition.stop();
    } catch {
      // ignore
    }
    resetMicButton();
    if (sameBtn) return;
  }

  const input = $(targetInputId);
  const baseText = input.value ? `${input.value.trim()} ` : "";
  const rec = new SpeechRec();
  rec.lang = lang;
  rec.interimResults = true;
  rec.continuous = false;
  rec.maxAlternatives = 1;

  activeRecognition = rec;
  activeMicBtn = buttonEl;
  buttonEl.classList.add("listening");
  buttonEl.textContent = "Listening...";
  let hadError = false;

  rec.onresult = (event) => {
    let finalText = "";
    let interimText = "";
    for (let i = 0; i < event.results.length; i += 1) {
      const chunk = event.results[i][0]?.transcript || "";
      if (event.results[i].isFinal) finalText += chunk;
      else interimText += chunk;
    }
    input.value = `${baseText}${finalText}${interimText}`.trimStart();
  };
  rec.onerror = (event) => {
    hadError = true;
    const msg = describeMicError(event?.error);
    if (msg) showToast(msg, 5200);
  };
  rec.onend = () => {
    resetMicButton(buttonEl);
    if (!hadError && !input.value.trim()) {
      showToast("Voice capture aagala ma. Thiruppi Speak tap pannu.", 3500);
    }
  };

  try {
    rec.start();
  } catch (err) {
    resetMicButton(buttonEl);
    showToast(`Mic start aagala: ${err?.message || "blocked"}. Keyboard mic use pannalaam ma.`, 4800);
  }
}

// API client (uses Worker proxy when available; falls back to direct browser call in static preview)
function getDeviceApiCfg() {
  return state.settings.api || { provider: "gemini", apiKey: "", model: "gemini-3.8-flash", baseUrl: "" };
}

function hasDeviceKey() {
  return Boolean(getDeviceApiCfg().apiKey?.trim());
}

function syncStatusBadges() {
  apiConfigured = serverConfigured || hasDeviceKey();
  const pill = $("statusPill");
  const cardBadge = $("apiCardBadge");
  const cfg = getDeviceApiCfg();

  if (hasDeviceKey()) {
    const label = `Live · ${cfg.provider}`;
    pill.textContent = label;
    pill.classList.remove("demo");
    if (cardBadge) {
      cardBadge.textContent = workerAvailable ? `Device Key (${cfg.provider})` : `Direct Preview (${cfg.provider})`;
      cardBadge.classList.remove("demo");
    }
    $("demoBanner").classList.add("hidden");
  } else if (serverConfigured) {
    pill.textContent = pinRequired ? "Live · PIN" : "Live";
    pill.classList.remove("demo");
    if (cardBadge) {
      cardBadge.textContent = "Server Secret (Gemini)";
      cardBadge.classList.remove("demo");
    }
    $("demoBanner").classList.add("hidden");
  } else {
    pill.textContent = "Demo Mode";
    pill.classList.add("demo");
    if (cardBadge) {
      cardBadge.textContent = "Demo Mode";
      cardBadge.classList.add("demo");
    }
    $("demoBanner").classList.remove("hidden");
  }
}

async function postApi(path, payload) {
  const cfg = getDeviceApiCfg();

  // If running under static preview (no Worker), call the chosen provider directly
  if (!workerAvailable) {
    if (!hasDeviceKey()) {
      throw new Error("API key innum set pannala. Books -> AI Provider & API Key-la key save pannunga.");
    }
    return callDirectAi(cfg, path, payload);
  }

  const headers = { "Content-Type": "application/json" };
  if (state.settings.pin) {
    headers["X-Family-Pin"] = state.settings.pin;
  }
  if (hasDeviceKey()) {
    headers["X-Api-Provider"] = cfg.provider || "gemini";
    headers["X-Api-Key"] = cfg.apiKey.trim();
    if (cfg.model?.trim()) headers["X-Api-Model"] = cfg.model.trim();
    if (cfg.baseUrl?.trim()) headers["X-Api-Base-Url"] = cfg.baseUrl.trim();
  }
  const res = await fetch(path, {
    method: "POST",
    headers,
    body: JSON.stringify(payload),
  });
  const json = await res.json().catch(() => ({ ok: false, error: "Network issue vandhirukku ma." }));
  if (!res.ok || !json.ok) {
    if (json.code === "PIN_REQUIRED") {
      showToast("Books -> Parent settings-la correct Family PIN podunga.");
    }
    throw new Error(json.error || "Request fail aayiduchu ma.");
  }
  return json.data;
}

async function checkHealth() {
  try {
    const res = await fetch("/api/health");
    if (!res.ok) throw new Error("Offline");
    const data = await res.json();
    workerAvailable = true;
    serverConfigured = Boolean(data.configured);
    pinRequired = Boolean(data.pinRequired);
  } catch {
    workerAvailable = false;
    serverConfigured = false;
  }
  syncStatusBadges();
}

function syncProviderFormUi(resetModel = false) {
  const provider = $("apiProviderSelect").value;
  const preset = PROVIDER_PRESETS[provider] || PROVIDER_PRESETS.gemini;
  $("apiProviderHint").textContent = preset.hint;
  $("apiBaseUrlField").classList.toggle("hidden", provider !== "custom");
  $("geminiModelChips")?.classList.toggle("hidden", provider !== "gemini");
  if (resetModel) {
    $("apiModelInput").value = preset.model;
    if (provider !== "custom") $("apiBaseUrlInput").value = "";
  }
  $("apiModelInput").placeholder = preset.model ? `e.g. ${preset.model}` : "Enter model ID";
}

// Subject & Chapter management
function getActiveChapter() {
  return $("chapterSelect").value || "General / Any Topic (snap page)";
}

async function refreshSavedFiles() {
  try {
    savedFilesCache = await listChapterFiles(currentSubject);
  } catch {
    savedFilesCache = [];
  }
  renderSavedFiles();
  updateAttachedBadge();
}

function getActiveChapterAttachments() {
  const ch = getActiveChapter();
  return savedFilesCache
    .filter((f) => f.chapter === ch)
    .slice(0, 2)
    .map((f) => ({ mimeType: f.mimeType, base64: f.base64, label: f.name }));
}

function updateAttachedBadge() {
  const ch = getActiveChapter();
  const hasSaved = savedFilesCache.some((f) => f.chapter === ch);
  $("attachedPdfBadge").classList.toggle("hidden", !hasSaved);
}

function renderChapters() {
  const list = state.chapters[currentSubject] || ["General / Any Topic (snap page)"];
  const sel = $("chapterSelect");
  const prev = sel.value;
  sel.innerHTML = list.map((c) => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join("");
  if (list.includes(prev)) sel.value = prev;
  updateAttachedBadge();
}

function selectSubject(subject) {
  currentSubject = subject;
  document.querySelectorAll(".subj-pill").forEach((b) => {
    b.classList.toggle("active", b.dataset.subject === subject);
  });
  $("bookSubtitle").textContent = state.bookNames[subject] || "";
  $("bookNameInput").value = state.bookNames[subject] || "";
  chatHistory = [];
  renderChapters();
  refreshSavedFiles();
}

// Attachment previews
function renderPreviewStrip(containerId, list, onRemove) {
  const el = $(containerId);
  if (!list.length) {
    el.classList.add("hidden");
    el.innerHTML = "";
    return;
  }
  el.classList.remove("hidden");
  el.innerHTML = list
    .map(
      (item, idx) => `
      <div class="preview-item">
        ${item.previewUrl ? `<img src="${item.previewUrl}" alt="Page preview" />` : ""}
        <span>${escapeHtml(item.name.slice(0, 18))}</span>
        <button class="preview-remove" type="button" data-rm="${idx}" aria-label="Remove">x</button>
      </div>`,
    )
    .join("");
  el.querySelectorAll("[data-rm]").forEach((btn) => {
    btn.addEventListener("click", () => onRemove(Number(btn.dataset.rm)));
  });
}

function mountPreviewRemove(previewId, targetList) {
  renderPreviewStrip(previewId, targetList, (idx) => {
    targetList.splice(idx, 1);
    mountPreviewRemove(previewId, targetList);
  });
}

async function handleImagePick(files, targetList, previewId, max = 3) {
  for (const file of Array.from(files || [])) {
    if (targetList.length >= max) {
      showToast(`Oru vaatti max ${max} photos podhum ma.`);
      break;
    }
    try {
      const compressed = await compressImageFile(file);
      targetList.push(compressed);
    } catch {
      showToast("Indha photo read panna mudiyala ma.");
    }
  }
  mountPreviewRemove(previewId, targetList);
}

// Collect combined attachments (saved chapter PDF + instant snapped photos)
function combineAttachments(livePhotos) {
  const saved = getActiveChapterAttachments();
  const live = livePhotos.map((p) => ({
    mimeType: p.mimeType,
    base64: p.base64,
    label: p.name,
  }));
  return [...saved, ...live].slice(0, 4);
}

// --- TAB 1: DOUBT ---
function renderDoubtReply(questionText, data) {
  const feed = $("doubtFeed");
  if (questionText) {
    const qDiv = document.createElement("div");
    qDiv.className = "reply-card user-q";
    qDiv.innerHTML = `<strong>Un kelvi:</strong> ${escapeHtml(questionText)}`;
    feed.prepend(qDiv);
  }

  const card = document.createElement("article");
  card.className = "reply-card";
  const kws = Array.isArray(data.examKeywords)
    ? data.examKeywords.map((k) => `<span class="kw-pill">${escapeHtml(k)}</span>`).join("")
    : "";

  card.innerHTML = `
    <div class="reply-head">
      <h3 class="reply-title">${escapeHtml(data.title)}</h3>
      <button class="btn btn-soft btn-sm listen-btn" type="button">Listen</button>
    </div>
    <div class="reply-body"><p>${formatRich(data.explanation)}</p></div>
    ${data.dailyLifeExample ? `<div class="example-box"><strong>Daily-life example:</strong> ${formatRich(data.dailyLifeExample)}</div>` : ""}
    ${kws ? `<div class="kw-list">${kws}</div>` : ""}
    ${data.quickCheckQuestion ? `<div class="check-q"><strong>Chinna kelvi:</strong> ${formatRich(data.quickCheckQuestion)}</div>` : ""}
  `;

  card.querySelector(".listen-btn").addEventListener("click", () => {
    speakText(data.speechText || data.explanation, "ta-IN");
  });

  // Insert right after the question card if present, otherwise prepend
  if (questionText && feed.firstChild) {
    feed.insertBefore(card, feed.firstChild.nextSibling);
  } else {
    feed.prepend(card);
  }
}

async function askDoubt() {
  const question = $("doubtInput").value.trim();
  const attachments = combineAttachments(doubtAttachments);
  if (!question && attachments.length === 0) {
    showToast("Kelvi type pannu ma, illa book page photo snap pannu.");
    return;
  }

  setLoading(true, "Akka nalla yosichu easy-aa solraanga ma...");
  try {
    const data = apiConfigured
      ? await postApi("/api/doubt", {
          subject: currentSubject,
          chapter: getActiveChapter(),
          question,
          styleMode: currentStyle,
          attachments,
          history: chatHistory.slice(-4),
        })
      : demoDoubt(currentSubject, question);

    renderDoubtReply(question || "(Snapped textbook page)", data);
    chatHistory.push(
      { role: "user", text: question || "Explain the snapped page." },
      { role: "model", text: `${data.title}: ${data.explanation}`.slice(0, 1200) },
    );
    addActivityLog(state, {
      kind: "Doubt",
      subject: currentSubject,
      chapter: getActiveChapter(),
      detail: question ? question.slice(0, 70) : "Snapped page doubt",
    });
    renderParentLog();

    $("doubtInput").value = "";
    doubtAttachments = [];
    renderPreviewStrip("doubtPreview", doubtAttachments, () => {});
  } catch (err) {
    showToast(err.message);
  } finally {
    setLoading(false);
  }
}

// --- TAB 2: ANSWER CHECK ---
function renderCheckResult(data) {
  const box = $("checkResultBox");
  const badgeCls =
    data.verdict === "excellent" ? "" : data.verdict === "needs_revision" ? "retry" : "warn";
  const missing = (data.missingPoints || [])
    .map((m) => `<li>${formatRich(m)}</li>`)
    .join("");

  box.innerHTML = `
    <article class="reply-card">
      <div class="reply-head">
        <div>
          <span class="score-badge ${badgeCls}">${escapeHtml(data.scoreLabel || "Checked")}</span>
          <h3 class="reply-title" style="margin-top:6px">Akka Feedback</h3>
        </div>
        <button class="btn btn-soft btn-sm" id="checkListenBtn" type="button">Listen</button>
      </div>
      ${data.transcribedAnswer ? `<p class="muted"><strong>Naan padichadhu:</strong> ${escapeHtml(data.transcribedAnswer)}</p>` : ""}
      <div class="reply-body"><p>${formatRich(data.praise)}</p></div>
      ${missing ? `<p style="margin:8px 0 4px;font-weight:700;font-size:0.86rem">Serkkalaam (Missing exam points):</p><ul class="bullet-list">${missing}</ul>` : ""}
      ${data.gentleHint ? `<div class="example-box"><strong>Gentle Hint:</strong> ${formatRich(data.gentleHint)}</div>` : ""}
      <details class="model-peek">
        <summary>Model Answer paarkalaamaa? (First try pannittu open pannu!)</summary>
        <p style="margin:8px 0 0">${formatRich(data.modelAnswer)}</p>
      </details>
    </article>
  `;
  $("checkListenBtn").addEventListener("click", () => {
    speakText(data.speechText || data.praise, "ta-IN");
  });
}

async function checkAnswer() {
  const answer = $("checkAnswerInput").value.trim();
  const question = $("checkQuestion").value.trim();
  const maxMarks = Number($("checkMarks").value) || 3;
  const attachments = combineAttachments(checkAttachments);
  if (!answer && checkAttachments.length === 0) {
    showToast("Un answer type pannu illa notebook photo snap pannu ma.");
    return;
  }

  setLoading(true, "Un answer-a gavanamaa paarkiren ma...");
  try {
    const data = apiConfigured
      ? await postApi("/api/check-answer", {
          subject: currentSubject,
          chapter: getActiveChapter(),
          question,
          answer,
          maxMarks,
          attachments,
        })
      : demoCheckAnswer(answer);

    renderCheckResult(data);
    addActivityLog(state, {
      kind: "Answer Check",
      subject: currentSubject,
      chapter: getActiveChapter(),
      detail: `${data.scoreLabel} · ${question || "Handwritten / typed answer"}`.slice(0, 75),
    });
    renderParentLog();
    checkAttachments = [];
    renderPreviewStrip("checkPreview", checkAttachments, () => {});
  } catch (err) {
    showToast(err.message);
  } finally {
    setLoading(false);
  }
}

// --- TAB 3: DICTATION ---
function renderDictationList() {
  const card = $("dictPracticeCard");
  if (!currentDictation.items.length) {
    card.classList.add("hidden");
    return;
  }
  card.classList.remove("hidden");
  $("dictToggleRevealBtn").textContent = currentDictation.revealed ? "Hide Words" : "Show Words";

  const container = $("dictWordList");
  container.innerHTML = currentDictation.items
    .map(
      (item, idx) => `
      <div class="dict-item">
        <div style="display:flex;align-items:center;gap:9px;min-width:0;flex:1">
          <span class="dict-num">${idx + 1}</span>
          <div style="min-width:0">
            <div style="font-weight:700">${currentDictation.revealed ? escapeHtml(item.word) : `Word ${idx + 1} · Hidden`}</div>
            ${item.meaningTanglish ? `<div class="muted">${escapeHtml(item.meaningTanglish)}</div>` : ""}
          </div>
        </div>
        <div class="row-wrap" style="gap:5px;flex-shrink:0">
          <button class="btn btn-soft btn-sm" data-say="${idx}" type="button">Speak</button>
          <button class="btn btn-amber btn-sm" data-slow="${idx}" type="button">Slow</button>
          ${item.sampleSentence ? `<button class="btn btn-soft btn-sm" data-sent="${idx}" type="button">Line</button>` : ""}
        </div>
      </div>`,
    )
    .join("");

  container.querySelectorAll("[data-say]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const it = currentDictation.items[Number(btn.dataset.say)];
      speakText(it.word, currentDictation.speechLang, 0.92);
    });
  });
  container.querySelectorAll("[data-slow]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const it = currentDictation.items[Number(btn.dataset.slow)];
      speakText(it.word, currentDictation.speechLang, 0.65);
    });
  });
  container.querySelectorAll("[data-sent]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const it = currentDictation.items[Number(btn.dataset.sent)];
      speakText(it.sampleSentence, currentDictation.speechLang, 0.85);
    });
  });
}

function useCustomDictationWords() {
  const raw = $("dictCustomInput").value.trim();
  if (!raw) {
    showToast("Comma pottu words enter pannunga ma.");
    return;
  }
  const words = raw
    .split(/[\n,]+/)
    .map((w) => w.trim())
    .filter(Boolean)
    .slice(0, 12);
  currentDictation = {
    items: words.map((w) => ({ word: w, meaningTanglish: "", sampleSentence: "" })),
    speechLang: currentSubject === "tamil" ? "ta-IN" : "en-IN",
    revealed: false,
  };
  $("dictIntroText").textContent = "Custom list ready ma! Speak tap panni methuvaa notebook-la ezhudhu.";
  $("dictResultBox").innerHTML = "";
  renderDictationList();
}

async function generateDictation() {
  const count = Number($("dictCount").value) || 5;
  const dictType = $("dictType").value;
  setLoading(true, "Dictation words ready panren ma...");
  try {
    const data = apiConfigured
      ? await postApi("/api/dictation", {
          action: "generate",
          subject: currentSubject,
          chapter: getActiveChapter(),
          count,
          dictType,
          attachments: getActiveChapterAttachments(),
        })
      : demoDictationGenerate(currentSubject, count);

    currentDictation = {
      items: data.items || [],
      speechLang: data.speechLang || (currentSubject === "tamil" ? "ta-IN" : "en-IN"),
      revealed: false,
    };
    $("dictIntroText").textContent = data.intro || "";
    $("dictResultBox").innerHTML = "";
    renderDictationList();
  } catch (err) {
    showToast(err.message);
  } finally {
    setLoading(false);
  }
}

async function checkDictation() {
  if (!currentDictation.items.length) {
    showToast("First dictation words ready pannu ma.");
    return;
  }
  const writtenText = $("dictWrittenInput").value.trim();
  if (!writtenText && dictAttachments.length === 0) {
    showToast("Ezhudhunaa notebook photo eduthu anuppu ma, illa type pannu.");
    return;
  }
  const targets = currentDictation.items.map((i) => i.word);
  setLoading(true, "Spelling ovvonna paarkiren ma...");
  try {
    const data = apiConfigured
      ? await postApi("/api/dictation", {
          action: "check",
          subject: currentSubject,
          chapter: getActiveChapter(),
          targets,
          writtenText,
          attachments: dictAttachments.map((p) => ({ mimeType: p.mimeType, base64: p.base64, label: p.name })),
        })
      : demoDictationCheck(targets);

    const rows = (data.results || [])
      .map(
        (r) => `
        <div class="dict-result-row ${escapeHtml(r.status)}">
          <div>
            <strong>${escapeHtml(r.target)}</strong>
            <div class="muted">You wrote: ${escapeHtml(r.written || "-")}</div>
          </div>
          <div style="text-align:right;max-width:52%">
            <div style="font-weight:700;text-transform:capitalize">${escapeHtml(r.status)}</div>
            <div class="muted">${escapeHtml(r.tip)}</div>
          </div>
        </div>`,
      )
      .join("");

    $("dictResultBox").innerHTML = `
      <article class="reply-card">
        <div class="reply-head">
          <div>
            <span class="score-badge">${data.correctCount} / ${data.totalCount} Correct</span>
            <h3 class="reply-title" style="margin-top:6px">Dictation Result</h3>
          </div>
          <button class="btn btn-soft btn-sm" id="dictListenBtn" type="button">Listen</button>
        </div>
        <p>${formatRich(data.summary)}</p>
        ${rows}
      </article>
    `;
    $("dictListenBtn").addEventListener("click", () => {
      speakText(data.speechText || data.summary, "ta-IN");
    });

    currentDictation.revealed = true;
    renderDictationList();
    addActivityLog(state, {
      kind: "Dictation",
      subject: currentSubject,
      chapter: getActiveChapter(),
      detail: `${data.correctCount}/${data.totalCount} correct`,
    });
    renderParentLog();
    dictAttachments = [];
    renderPreviewStrip("dictPreview", dictAttachments, () => {});
  } catch (err) {
    showToast(err.message);
  } finally {
    setLoading(false);
  }
}

// --- TAB 4: QUIZ & FLASHCARDS ---
async function generateQuiz() {
  const topicNote = $("quizTopicInput").value.trim();
  setLoading(true, "5 chinna questions ready panren ma...");
  try {
    const data = apiConfigured
      ? await postApi("/api/quiz", {
          subject: currentSubject,
          chapter: getActiveChapter(),
          topicNote,
          attachments: getActiveChapterAttachments(),
        })
      : demoQuiz();

    const qList = data.questions || [];
    let score = 0;
    const answered = new Set();

    const quizBox = $("quizBox");
    quizBox.innerHTML = `
      <div class="card">
        <div class="row-wrap" style="justify-content:space-between;margin-bottom:8px">
          <p class="muted" style="margin:0">${formatRich(data.intro || "")}</p>
          <span class="score-badge" id="quizScoreLive">0 / ${qList.length}</span>
        </div>
        ${qList
          .map(
            (q, qi) => `
          <div class="quiz-card" data-qi="${qi}">
            <span class="skill-tag">${escapeHtml(q.skillTag || "Understanding")}</span>
            <div style="font-weight:700;font-size:0.92rem">${qi + 1}. ${escapeHtml(q.question)}</div>
            ${(q.options || [])
              .map(
                (opt, oi) => `<button class="quiz-opt" type="button" data-qi="${qi}" data-oi="${oi}">${escapeHtml(opt)}</button>`,
              )
              .join("")}
            <div class="muted hidden" id="qexp-${qi}" style="margin-top:8px"></div>
          </div>`,
          )
          .join("")}
      </div>
    `;

    quizBox.querySelectorAll(".quiz-opt").forEach((btn) => {
      btn.addEventListener("click", () => {
        const qi = Number(btn.dataset.qi);
        const oi = Number(btn.dataset.oi);
        if (answered.has(qi)) return;
        answered.add(qi);
        const q = qList[qi];
        const card = quizBox.querySelector(`.quiz-card[data-qi="${qi}"]`);
        card.querySelectorAll(".quiz-opt").forEach((ob, idx) => {
          if (idx === q.correctIndex) ob.classList.add("right");
          else if (idx === oi) ob.classList.add("wrong");
          ob.disabled = true;
        });
        if (oi === q.correctIndex) score += 1;
        $("quizScoreLive").textContent = `${score} / ${qList.length}`;
        const exp = $(`qexp-${qi}`);
        exp.classList.remove("hidden");
        exp.innerHTML = `${oi === q.correctIndex ? "<strong>Super ma!</strong> " : "<strong>Parava illa ma — </strong>"}${formatRich(q.explanationTanglish)}`;
        if (answered.size === qList.length) {
          addActivityLog(state, {
            kind: "Quiz",
            subject: currentSubject,
            chapter: getActiveChapter(),
            detail: `${score}/${qList.length} ${topicNote ? `(${topicNote})` : ""}`.trim(),
          });
          renderParentLog();
        }
      });
    });

    const fc = data.flashcards || [];
    $("flashcardBox").innerHTML = fc.length
      ? `
        <div class="card">
          <h3 class="card-title">Flip Flashcards (Tap to flip!)</h3>
          <div class="flashcard-grid">
            ${fc
              .map(
                (f, idx) => `
              <button class="flashcard" type="button" data-fi="${idx}">
                <strong class="fc-text">${escapeHtml(f.front)}</strong>
                <small>Tap to see answer</small>
              </button>`,
              )
              .join("")}
          </div>
        </div>`
      : "";

    $("flashcardBox").querySelectorAll(".flashcard").forEach((card) => {
      card.addEventListener("click", () => {
        const f = fc[Number(card.dataset.fi)];
        const flipped = card.classList.toggle("flipped");
        const txt = card.querySelector(".fc-text");
        const sub = card.querySelector("small");
        if (flipped) {
          txt.innerHTML = formatRich(f.backTanglish);
          sub.textContent = "Tap to flip back";
        } else {
          txt.textContent = f.front;
          sub.textContent = "Tap to see answer";
        }
      });
    });
  } catch (err) {
    showToast(err.message);
  } finally {
    setLoading(false);
  }
}

// --- TAB 5: BOOKS & PARENT ---
function renderSavedFiles() {
  const listEl = $("savedFilesList");
  if (!savedFilesCache.length) {
    listEl.innerHTML = `<p class="muted" style="margin:6px 0 0">Indha subject-la innum chapter PDF upload pannala. Need irundhaa upload pannunga — illa Doubt tab-la instant-aa page photo snap pannalaam!</p>`;
    return;
  }
  listEl.innerHTML = savedFilesCache
    .map(
      (f) => `
      <div class="saved-item">
        <div style="min-width:0">
          <div style="font-weight:700">${escapeHtml(f.chapter)}</div>
          <div class="muted">${escapeHtml(f.name)} · ${formatBytes(f.sizeBytes)}</div>
        </div>
        <button class="btn btn-danger btn-sm" type="button" data-del-file="${escapeHtml(f.id)}">Remove</button>
      </div>`,
    )
    .join("");
  listEl.querySelectorAll("[data-del-file]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      await deleteChapterFile(btn.dataset.delFile);
      showToast("File removed.");
      refreshSavedFiles();
    });
  });
}

function renderParentLog() {
  const el = $("parentLogList");
  if (!state.logs.length) {
    el.innerHTML = `<p class="muted">Innum activity illa ma.</p>`;
    return;
  }
  el.innerHTML = state.logs
    .slice(0, 20)
    .map((l) => {
      const time = new Date(l.at).toLocaleString("en-IN", {
        day: "numeric",
        month: "short",
        hour: "2-digit",
        minute: "2-digit",
      });
      return `
        <div class="log-item">
          <div><strong>${escapeHtml(l.kind)}</strong> · ${escapeHtml(l.subject)}</div>
          <div>${escapeHtml(l.detail)}</div>
          <div class="log-meta">${escapeHtml(l.chapter)} · ${escapeHtml(time)}</div>
        </div>`;
    })
    .join("");
}

// Navigation
function switchTab(tab) {
  document.querySelectorAll(".nav-btn").forEach((b) => {
    b.classList.toggle("active", b.dataset.tab === tab);
  });
  document.querySelectorAll(".tab-panel").forEach((p) => {
    p.classList.toggle("active", p.id === `tab-${tab}`);
  });
  if (tab === "books") {
    refreshSavedFiles();
    renderParentLog();
  }
  window.scrollTo({ top: 0, behavior: "smooth" });
}

// Wire up events
function init() {
  // Bottom nav
  document.querySelectorAll(".nav-btn").forEach((btn) => {
    btn.addEventListener("click", () => switchTab(btn.dataset.tab));
  });

  // Subjects
  document.querySelectorAll(".subj-pill").forEach((btn) => {
    btn.addEventListener("click", () => selectSubject(btn.dataset.subject));
  });

  $("chapterSelect").addEventListener("change", updateAttachedBadge);

  // Doubt style chips
  document.querySelectorAll("#doubtStyleRow .chip").forEach((chip) => {
    chip.addEventListener("click", () => {
      currentStyle = chip.dataset.style;
      document.querySelectorAll("#doubtStyleRow .chip").forEach((c) => c.classList.toggle("active", c === chip));
    });
  });

  // Doubt actions
  $("doubtPhotoInput").addEventListener("change", (e) => {
    handleImagePick(e.target.files, doubtAttachments, "doubtPreview", 3);
    e.target.value = "";
  });
  $("doubtGalleryInput").addEventListener("change", (e) => {
    handleImagePick(e.target.files, doubtAttachments, "doubtPreview", 3);
    e.target.value = "";
  });
  $("doubtMicBtn").addEventListener("click", () => {
    toggleMic("doubtInput", $("doubtMicBtn"), currentSubject === "tamil" ? "ta-IN" : "en-IN");
  });
  $("doubtSendBtn").addEventListener("click", askDoubt);

  // Answer Check actions
  $("checkPhotoInput").addEventListener("change", (e) => {
    handleImagePick(e.target.files, checkAttachments, "checkPreview", 3);
    e.target.value = "";
  });
  $("checkGalleryInput").addEventListener("change", (e) => {
    handleImagePick(e.target.files, checkAttachments, "checkPreview", 3);
    e.target.value = "";
  });
  $("checkMicBtn").addEventListener("click", () => {
    toggleMic("checkAnswerInput", $("checkMicBtn"), currentSubject === "tamil" ? "ta-IN" : "en-IN");
  });
  $("checkSendBtn").addEventListener("click", checkAnswer);

  // Dictation actions
  $("dictUseCustomBtn").addEventListener("click", useCustomDictationWords);
  $("dictGenerateBtn").addEventListener("click", generateDictation);
  $("dictToggleRevealBtn").addEventListener("click", () => {
    currentDictation.revealed = !currentDictation.revealed;
    renderDictationList();
  });
  $("dictPhotoInput").addEventListener("change", (e) => {
    dictAttachments = [];
    handleImagePick(e.target.files, dictAttachments, "dictPreview", 1);
    e.target.value = "";
  });
  $("dictCheckBtn").addEventListener("click", checkDictation);

  // Quiz
  $("quizGenerateBtn").addEventListener("click", generateQuiz);

  // Books
  $("saveBookNameBtn").addEventListener("click", () => {
    const val = $("bookNameInput").value.trim();
    if (!val) return;
    state.bookNames[currentSubject] = val;
    saveState(state);
    $("bookSubtitle").textContent = val;
    showToast("Book name saved!");
  });

  $("addChapterBtn").addEventListener("click", () => {
    const val = $("manualChapterInput").value.trim();
    if (!val) return;
    state.chapters[currentSubject] = state.chapters[currentSubject] || [];
    if (!state.chapters[currentSubject].includes(val)) {
      state.chapters[currentSubject].push(val);
      saveState(state);
    }
    $("manualChapterInput").value = "";
    renderChapters();
    $("chapterSelect").value = val;
    updateAttachedBadge();
    showToast("Chapter added!");
  });

  $("contentsPhotoInput").addEventListener("change", async (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (!apiConfigured) {
      showToast("Demo Mode: Live Gemini key set pannaa Contents page auto-read aagum!");
      return;
    }
    setLoading(true, "Contents page-la chapters padikkiren...");
    try {
      const att = await readChapterFile(file);
      const data = await postApi("/api/extract-contents", {
        subject: currentSubject,
        attachments: [{ mimeType: att.mimeType, base64: att.base64, label: att.name }],
      });
      if (data.bookTitle) {
        state.bookNames[currentSubject] = data.bookTitle;
        $("bookNameInput").value = data.bookTitle;
        $("bookSubtitle").textContent = data.bookTitle;
      }
      const extracted = (data.chapters || []).map((c) => `Ch ${c.number} - ${c.title}`);
      if (extracted.length) {
        state.chapters[currentSubject] = ["General / Any Topic (snap page)", ...extracted];
        saveState(state);
        renderChapters();
        $("contentsHint").textContent = `${extracted.length} chapters added!`;
        showToast(`${extracted.length} chapters auto-added!`);
      } else {
        showToast("Chapters clear-aa theriyala. Bright photo eduthu try pannunga.");
      }
    } catch (err) {
      showToast(err.message);
    } finally {
      setLoading(false);
    }
  });

  $("chapterPdfInput").addEventListener("change", async (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    const chapter = getActiveChapter();
    setLoading(true, "Chapter phone-la save aagudhu...");
    try {
      const encoded = await readChapterFile(file);
      await saveChapterFile({
        id: `${currentSubject}-${Date.now()}`,
        subject: currentSubject,
        chapter,
        name: encoded.name,
        mimeType: encoded.mimeType,
        base64: encoded.base64,
        sizeBytes: encoded.sizeBytes,
        addedAt: new Date().toISOString(),
      });
      showToast("Chapter saved privately on this phone!");
      await refreshSavedFiles();
    } catch (err) {
      showToast(err.message);
    } finally {
      setLoading(false);
    }
  });

  // Status pill jumps directly to AI Provider & API Key settings
  $("statusPill").setAttribute("role", "button");
  $("statusPill").setAttribute("title", "Tap to update AI provider or API key");
  $("statusPill").addEventListener("click", () => {
    switchTab("books");
    setTimeout(() => $("apiSettingsCard")?.scrollIntoView({ behavior: "smooth", block: "start" }), 120);
  });

  // AI Provider & API Key Dashboard Controls
  const apiCfg = getDeviceApiCfg();
  $("apiProviderSelect").value = apiCfg.provider || "gemini";
  $("apiModelInput").value = apiCfg.model || PROVIDER_PRESETS[apiCfg.provider || "gemini"]?.model || "";
  $("apiBaseUrlInput").value = apiCfg.baseUrl || "";
  $("apiKeyInput").value = apiCfg.apiKey || "";
  syncProviderFormUi(false);

  $("apiProviderSelect").addEventListener("change", () => syncProviderFormUi(true));
  document.querySelectorAll("[data-model-pick]").forEach((btn) => {
    btn.addEventListener("click", () => {
      $("apiModelInput").value = btn.dataset.modelPick;
      showToast(`Model set to ${btn.dataset.modelPick} — tap Save & Activate!`);
    });
  });
  $("toggleApiKeyBtn").addEventListener("click", () => {
    const inp = $("apiKeyInput");
    const show = inp.type === "password";
    inp.type = show ? "text" : "password";
    $("toggleApiKeyBtn").textContent = show ? "Hide" : "Show";
  });

  const persistApiFromForm = () => {
    const provider = $("apiProviderSelect").value;
    const preset = PROVIDER_PRESETS[provider] || PROVIDER_PRESETS.gemini;
    state.settings.api = {
      provider,
      model: $("apiModelInput").value.trim() || preset.model,
      baseUrl: provider === "custom" ? $("apiBaseUrlInput").value.trim() : "",
      apiKey: $("apiKeyInput").value.trim(),
    };
    saveState(state);
    syncStatusBadges();
  };

  $("saveApiBtn").addEventListener("click", () => {
    persistApiFromForm();
    $("apiTestResult").textContent = hasDeviceKey()
      ? `Saved! Using ${state.settings.api.provider} (${state.settings.api.model || "default"}).`
      : serverConfigured
        ? "Blank key saved — using server secret."
        : "Saved. No key set yet, staying in Demo Mode.";
    showToast(hasDeviceKey() ? "API key saved — Live mode active!" : "API settings updated!");
  });

  $("testApiBtn").addEventListener("click", async () => {
    persistApiFromForm();
    if (!apiConfigured) {
      $("apiTestResult").textContent = "Please paste an API key first.";
      showToast("First API key enter pannunga.");
      return;
    }
    $("apiTestResult").textContent = "Testing connection...";
    setLoading(true, "API key test panren ma...");
    try {
      const data = await postApi("/api/test-key", { subject: currentSubject });
      $("apiTestResult").textContent = `Connected! Akka says: "${data.reply || "Vanakkam ma!"}"`;
      showToast("Connection works!");
    } catch (err) {
      $("apiTestResult").textContent = `Error: ${err.message}`;
      showToast(err.message, 4800);
    } finally {
      setLoading(false);
    }
  });

  $("clearApiBtn").addEventListener("click", () => {
    $("apiKeyInput").value = "";
    persistApiFromForm();
    $("apiTestResult").textContent = serverConfigured
      ? "Device key cleared — back to Worker server secret."
      : "Device key cleared — back to Demo Mode.";
    showToast("Device API key cleared.");
  });

  // Settings
  $("familyPinInput").value = state.settings.pin || "";
  $("speechRateInput").value = String(state.settings.speechRate || 0.92);
  $("saveSettingsBtn").addEventListener("click", () => {
    state.settings.pin = $("familyPinInput").value.trim();
    state.settings.speechRate = Number($("speechRateInput").value) || 0.92;
    saveState(state);
    showToast("Settings saved!");
  });

  $("testVoiceBtn").addEventListener("click", () => {
    speakText("வணக்கம் மா! நான் பாடம் அக்கா. எந்த doubt இருந்தாலும் தயங்காம கேளு.", "ta-IN");
  });

  $("exportLogBtn").addEventListener("click", () => {
    const blob = new Blob([JSON.stringify(state.logs, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "paadam-akka-study-log.json";
    a.click();
    URL.revokeObjectURL(a.href);
  });

  $("clearLogBtn").addEventListener("click", () => {
    if (!confirm("Activity log clear pannava?")) return;
    state.logs = [];
    saveState(state);
    renderParentLog();
    showToast("Log cleared.");
  });

  // Service worker for PWA install
  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("/sw.js").catch(() => {});
  }

  // Warm up voices list on Android Chrome
  if ("speechSynthesis" in window) {
    window.speechSynthesis.getVoices();
  }

  selectSubject("science");
  renderParentLog();
  checkHealth();
}

init();
