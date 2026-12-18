const STORAGE_KEY = "paadam_akka_state_v1";
const DB_NAME = "paadam_akka_books_db";
const DB_VERSION = 1;
const STORE_NAME = "chapter_files";

export const DEFAULT_BOOKS = {
  science: "Collins Science Now 8 (2026 edition)",
  english: "TN Samacheer Kalvi Class 8 English",
  tamil: "TN Samacheer Kalvi Class 8 Tamil",
  maths: "Collins Class 8 Maths (add exact name)",
  social: "Collins Class 8 Social (add exact name)",
};

const DEFAULT_CHAPTERS = {
  science: ["General / Any Topic (snap page)"],
  english: ["General / Any Topic (snap page)"],
  tamil: ["General / Any Topic (snap page)"],
  maths: ["General / Any Topic (snap page)"],
  social: ["General / Any Topic (snap page)"],
};

export function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const defaultApi = { provider: "gemini", apiKey: "", model: "gemini-3.8-flash", baseUrl: "" };
    if (!raw) {
      return {
        bookNames: { ...DEFAULT_BOOKS },
        chapters: structuredClone(DEFAULT_CHAPTERS),
        settings: { pin: "", speechRate: 0.92, api: { ...defaultApi } },
        logs: [],
      };
    }
    const parsed = JSON.parse(raw);
    return {
      bookNames: { ...DEFAULT_BOOKS, ...(parsed.bookNames || {}) },
      chapters: { ...structuredClone(DEFAULT_CHAPTERS), ...(parsed.chapters || {}) },
      settings: {
        pin: "",
        speechRate: 0.92,
        ...(parsed.settings || {}),
        api: { ...defaultApi, ...(parsed.settings?.api || {}) },
      },
      logs: Array.isArray(parsed.logs) ? parsed.logs.slice(0, 100) : [],
    };
  } catch {
    return {
      bookNames: { ...DEFAULT_BOOKS },
      chapters: structuredClone(DEFAULT_CHAPTERS),
      settings: { pin: "", speechRate: 0.92, api: { provider: "gemini", apiKey: "", model: "gemini-3.8-flash", baseUrl: "" } },
      logs: [],
    };
  }
}

export function saveState(state) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}

export function addActivityLog(state, entry) {
  state.logs.unshift({
    id: crypto.randomUUID ? crypto.randomUUID().slice(0, 8) : String(Date.now()),
    at: new Date().toISOString(),
    ...entry,
  });
  state.logs = state.logs.slice(0, 100);
  saveState(state);
}

// IndexedDB for private chapter PDFs & page scans on device
function openDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        const store = db.createObjectStore(STORE_NAME, { keyPath: "id" });
        store.createIndex("subject", "subject", { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function saveChapterFile(record) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readwrite");
    tx.objectStore(STORE_NAME).put(record);
    tx.oncomplete = () => resolve(record);
    tx.onerror = () => reject(tx.error);
  });
}

export async function listChapterFiles(subject) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readonly");
    const store = tx.objectStore(STORE_NAME);
    const req = subject ? store.index("subject").getAll(subject) : store.getAll();
    req.onsuccess = () => resolve(req.result || []);
    req.onerror = () => reject(req.error);
  });
}

export async function deleteChapterFile(id) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readwrite");
    tx.objectStore(STORE_NAME).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}
