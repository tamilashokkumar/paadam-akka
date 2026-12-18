import {
  BASE_PERSONA,
  CHECK_ANSWER_SCHEMA,
  CONTENTS_SCHEMA,
  DICTATION_CHECK_SCHEMA,
  DICTATION_GENERATE_SCHEMA,
  DOUBT_SCHEMA,
  QUIZ_SCHEMA,
  SUBJECT_BOOKS,
  buildContextHeader,
  type SubjectId,
} from "./prompts";
import {
  PROVIDER_DEFAULTS,
  ProviderError,
  callAiStructured,
  normalizeProviderId,
  type AttachmentInput,
  type ContentTurn,
  type ProviderConfig,
} from "./providers";

type RuntimeEnv = Env & {
  readonly GEMINI_API_KEY?: string;
  readonly APP_ACCESS_PIN?: string;
};

const MAX_BODY_BYTES = 14 * 1024 * 1024;
const MAX_ATTACHMENTS = 4;
const ALLOWED_MIME_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "application/pdf",
]);
const ALLOWED_SUBJECTS = new Set<SubjectId>([
  "tamil",
  "english",
  "science",
  "maths",
  "social",
]);

const SECURITY_HEADERS: Record<string, string> = {
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
  "X-Frame-Options": "DENY",
  "Cache-Control": "no-store",
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      ...SECURITY_HEADERS,
    },
  });
}

function logEvent(level: "info" | "error", event: string, details: Record<string, unknown>): void {
  const payload = JSON.stringify({ level, event, ts: new Date().toISOString(), ...details });
  if (level === "error") console.error(payload);
  else console.log(payload);
}

async function timingSafePinEqual(provided: string, expected: string): Promise<boolean> {
  const encoder = new TextEncoder();
  const [providedHash, expectedHash] = await Promise.all([
    crypto.subtle.digest("SHA-256", encoder.encode(provided)),
    crypto.subtle.digest("SHA-256", encoder.encode(expected)),
  ]);
  return crypto.subtle.timingSafeEqual(providedHash, expectedHash);
}

function resolveProviderConfig(request: Request, env: RuntimeEnv): ProviderConfig {
  const overrideKey = (request.headers.get("X-Api-Key") || "").trim();
  if (overrideKey) {
    const provider = normalizeProviderId(request.headers.get("X-Api-Provider"));
    const defaults = PROVIDER_DEFAULTS[provider];
    const model = (request.headers.get("X-Api-Model") || "").trim() || defaults.model;
    const baseUrl = (request.headers.get("X-Api-Base-Url") || "").trim() || defaults.baseUrl;
    return { provider, apiKey: overrideKey, model, baseUrl };
  }
  return {
    provider: "gemini",
    apiKey: env.GEMINI_API_KEY?.trim() || "",
    model: (env.GEMINI_MODEL || PROVIDER_DEFAULTS.gemini.model).trim(),
    baseUrl: PROVIDER_DEFAULTS.gemini.baseUrl,
  };
}

class HttpError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function readBoundedJson(request: Request): Promise<Record<string, unknown>> {
  const contentLengthHeader = request.headers.get("Content-Length");
  if (contentLengthHeader) {
    const declared = Number(contentLengthHeader);
    if (!Number.isFinite(declared) || declared > MAX_BODY_BYTES) {
      throw new HttpError(413, "Upload romba perusaa irukku ma. Chinna chapter PDF (under 9.5 MB) illa clear page photo anuppu.");
    }
  }

  if (!request.body) {
    throw new HttpError(400, "Empty request body.");
  }

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    totalBytes += value.byteLength;
    if (totalBytes > MAX_BODY_BYTES) {
      await reader.cancel();
      throw new HttpError(413, "Upload romba perusaa irukku ma. Chinna chapter PDF (under 9.5 MB) illa clear page photo anuppu.");
    }
    chunks.push(value);
  }

  const merged = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }

  try {
    const parsed: unknown = JSON.parse(new TextDecoder().decode(merged));
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new Error("Expected JSON object");
    }
    return parsed as Record<string, unknown>;
  } catch {
    throw new HttpError(400, "Invalid JSON payload.");
  }
}

function normalizeSubject(raw: unknown): SubjectId {
  if (typeof raw === "string" && ALLOWED_SUBJECTS.has(raw as SubjectId)) {
    return raw as SubjectId;
  }
  return "science";
}

function normalizeString(raw: unknown, maxLen: number): string {
  if (typeof raw !== "string") return "";
  return raw.trim().slice(0, maxLen);
}

function normalizeAttachments(raw: unknown): AttachmentInput[] {
  if (!Array.isArray(raw)) return [];
  const valid: AttachmentInput[] = [];
  for (const item of raw.slice(0, MAX_ATTACHMENTS)) {
    if (!item || typeof item !== "object") continue;
    const obj = item as Record<string, unknown>;
    const mimeType = typeof obj.mimeType === "string" ? obj.mimeType.trim() : "";
    const base64 = typeof obj.base64 === "string" ? obj.base64.trim() : "";
    const label = typeof obj.label === "string" ? obj.label.trim().slice(0, 80) : undefined;
    if (!ALLOWED_MIME_TYPES.has(mimeType) || !base64) continue;
    if (base64.length > 13_500_000) {
      throw new HttpError(413, "File konjam perusaa irukku ma. PDF compress pannalaam illa page photo edukkaalaam.");
    }
    valid.push({ mimeType, base64, label });
  }
  return valid;
}

function normalizeHistory(raw: unknown): ContentTurn[] {
  if (!Array.isArray(raw)) return [];
  const out: ContentTurn[] = [];
  for (const item of raw.slice(-6)) {
    if (!item || typeof item !== "object") continue;
    const obj = item as Record<string, unknown>;
    const role = obj.role === "model" ? "model" : obj.role === "user" ? "user" : null;
    const text = normalizeString(obj.text, 1500);
    if (role && text) out.push({ role, text });
  }
  return out;
}

async function handleDoubt(body: Record<string, unknown>, cfg: ProviderConfig, requestId: string): Promise<Response> {
  const subject = normalizeSubject(body.subject);
  const chapter = normalizeString(body.chapter, 120);
  const question = normalizeString(body.question, 2000);
  const styleMode = normalizeString(body.styleMode, 24) || "explain";
  const attachments = normalizeAttachments(body.attachments);
  const history = normalizeHistory(body.history);

  if (!question && attachments.length === 0) {
    throw new HttpError(400, "Oru chinna kelvi type pannu ma, illa page photo snap pannu.");
  }

  const modeHint =
    styleMode === "example"
      ? "Focus heavily on one super relatable everyday Thanjavur/Delta life example to make the concept click."
      : styleMode === "summary"
        ? "Give a neat quick-revision summary in 3-5 tiny points suitable before a test."
        : styleMode === "easy"
          ? "Explain even more simply, like breaking it down slowly for a first-time learner, step by step."
          : "Explain the doubt warmly, step by step, with a relatable everyday example and exact bold exam keywords.";

  const userText = [
    buildContextHeader(subject, chapter, attachments.length > 0),
    `Task: ${modeHint}`,
    question
      ? `Student's doubt: ${question}`
      : "Student snapped a textbook page without typing a question. Read the main concept/paragraph visible and explain it gently in softer Delta Tanglish.",
  ].join("\n\n");

  const turns: ContentTurn[] = [
    ...history,
    { role: "user", text: userText, attachments },
  ];

  const result = await callAiStructured(cfg, BASE_PERSONA, turns, DOUBT_SCHEMA, requestId);
  return jsonResponse({ ok: true, data: result });
}

async function handleCheckAnswer(body: Record<string, unknown>, cfg: ProviderConfig, requestId: string): Promise<Response> {
  const subject = normalizeSubject(body.subject);
  const chapter = normalizeString(body.chapter, 120);
  const questionText = normalizeString(body.question, 1500);
  const studentAnswer = normalizeString(body.answer, 3000);
  const maxMarks = Math.min(Math.max(Number(body.maxMarks) || 3, 1), 10);
  const attachments = normalizeAttachments(body.attachments);

  if (!studentAnswer && attachments.length === 0) {
    throw new HttpError(400, "Un answer-a type pannu, sollu, illa notebook photo eduthu anuppu ma.");
  }

  const userText = [
    buildContextHeader(subject, chapter, attachments.length > 0),
    `Task: Gently check the student's answer out of ${maxMarks} marks.`,
    `Question: ${questionText || "Infer the question from attached page/notebook photo if visible; otherwise evaluate the written answer content."}`,
    studentAnswer
      ? `Student's typed/spoken answer: ${studentAnswer}`
      : "Student attached a photo of her handwritten answer. Read it carefully first and transcribe it cleanly into transcribedAnswer.",
    "Always start by praising whatever is right. Never discourage her. Keep missingPoints super clear and short with **bold** exact exam keywords.",
  ].join("\n\n");

  const result = await callAiStructured(
    cfg,
    BASE_PERSONA,
    [{ role: "user", text: userText, attachments }],
    CHECK_ANSWER_SCHEMA,
    requestId,
  );
  return jsonResponse({ ok: true, data: result });
}

async function handleDictation(body: Record<string, unknown>, cfg: ProviderConfig, requestId: string): Promise<Response> {
  const subject = normalizeSubject(body.subject);
  const chapter = normalizeString(body.chapter, 120);
  const action = normalizeString(body.action, 20);
  const attachments = normalizeAttachments(body.attachments);

  if (action === "check") {
    const rawTargets = Array.isArray(body.targets) ? body.targets : [];
    const targets = rawTargets.map((t) => normalizeString(t, 120)).filter(Boolean).slice(0, 15);
    const typedAttempt = normalizeString(body.writtenText, 2000);

    if (targets.length === 0) throw new HttpError(400, "First dictation words generate pannu ma.");
    if (!typedAttempt && attachments.length === 0) {
      throw new HttpError(400, "Ezhudhunaa notebook photo eduthu anuppu ma, illa words type pannu.");
    }

    const userText = [
      buildContextHeader(subject, chapter, attachments.length > 0),
      "Task: Check the student's dictation spelling sheet word by word against this target list:",
      targets.map((w, i) => `${i + 1}. ${w}`).join("\n"),
      typedAttempt
        ? `Student typed: ${typedAttempt}`
        : "Student snapped a photo of her handwritten dictation words. Read each numbered or lined word carefully.",
      "Be very kind and accurate! Mark 'correct' for exact spelling (ignore minor capitalization), 'close' for 1-2 letter slip, 'retry' for bigger mismatch or skipped word. Give a gentle memory tip for any non-correct word.",
    ].join("\n\n");

    const result = await callAiStructured(
      cfg,
      BASE_PERSONA,
      [{ role: "user", text: userText, attachments }],
      DICTATION_CHECK_SCHEMA,
      requestId,
    );
    return jsonResponse({ ok: true, data: result });
  }

  const count = Math.min(Math.max(Number(body.count) || 6, 3), 12);
  const difficulty = normalizeString(body.difficulty, 20) || "medium";
  const topicNote = normalizeString(body.topicNote, 500);
  const dictType = normalizeString(body.dictType, 20) === "sentences" ? "short sentences" : "key vocabulary/spelling words";

  const userText = [
    buildContextHeader(subject, chapter, attachments.length > 0),
    `Task: Create ${count} ${dictType} for dictation practice at ${difficulty} Class 8 level.`,
    topicNote ? `Parent/student note: ${topicNote}` : "",
    subject === "tamil"
      ? "For Tamil subject, put target 'word' in accurate Tamil spelling and set speechLang to 'ta-IN'. Keep intro and meaningTanglish in pure Tanglish (no Tamil Unicode)."
      : "Keep target 'word' and 'sampleSentence' in accurate English spelling and set speechLang to 'en-IN'. Keep intro and meaningTanglish in pure Tanglish (no Tamil Unicode).",
  ]
    .filter(Boolean)
    .join("\n\n");

  const result = await callAiStructured(
    cfg,
    BASE_PERSONA,
    [{ role: "user", text: userText, attachments }],
    DICTATION_GENERATE_SCHEMA,
    requestId,
  );
  return jsonResponse({ ok: true, data: result });
}

async function handleQuiz(body: Record<string, unknown>, cfg: ProviderConfig, requestId: string): Promise<Response> {
  const subject = normalizeSubject(body.subject);
  const chapter = normalizeString(body.chapter, 120);
  const topicNote = normalizeString(body.topicNote, 500);
  const attachments = normalizeAttachments(body.attachments);

  const userText = [
    buildContextHeader(subject, chapter, attachments.length > 0),
    "Task: Create a fun quick-revision pack for an 8th standard student:",
    "- 5 multiple-choice questions (4 options each, clear single correctIndex 0-3). Tag each with Bloom's level (Remembering / Understanding / Applying), matching NCF-aligned Collins Science Now 8 style.",
    "- 4 short flashcards (front: concept/term, backTanglish: super easy memory aid in pure Tanglish with **bold** keywords).",
    topicNote ? `Focus topic: ${topicNote}` : "",
    "Keep explanations warm, gentle, and pure Tanglish (no Tamil Unicode characters).",
  ]
    .filter(Boolean)
    .join("\n\n");

  const result = await callAiStructured(
    cfg,
    BASE_PERSONA,
    [{ role: "user", text: userText, attachments }],
    QUIZ_SCHEMA,
    requestId,
  );
  return jsonResponse({ ok: true, data: result });
}

async function handleExtractContents(body: Record<string, unknown>, cfg: ProviderConfig, requestId: string): Promise<Response> {
  const subject = normalizeSubject(body.subject);
  const attachments = normalizeAttachments(body.attachments);
  if (attachments.length === 0) {
    throw new HttpError(400, "Contents page photo illa PDF attach pannunga.");
  }

  const userText = [
    `Subject: ${SUBJECT_BOOKS[subject].label}`,
    `Expected textbook: ${SUBJECT_BOOKS[subject].book}`,
    "Task: Read the attached Table of Contents / Index page(s) accurately and extract the exact chapter numbers and titles in order. Do not invent chapters that are not visible.",
    "Return pure Latin letters / English titles (for Tamil book titles, transliterate softly into Tanglish so dropdowns remain easy to scan).",
  ].join("\n\n");

  const result = await callAiStructured(
    cfg,
    "You are an accurate textbook Table of Contents extractor. Return strict JSON only.",
    [{ role: "user", text: userText, attachments }],
    CONTENTS_SCHEMA,
    requestId,
  );
  return jsonResponse({ ok: true, data: result });
}

async function handleTestKey(cfg: ProviderConfig, requestId: string): Promise<Response> {
  const result = await callAiStructured<{ reply: string }>(
    cfg,
    "You are Paadam Akka. Reply with strict JSON containing one warm 6-word greeting in pure Tanglish (no Tamil script).",
    [{ role: "user", text: "Say a tiny hello to confirm connection works." }],
    {
      type: "object",
      properties: { reply: { type: "string" } },
      required: ["reply"],
    },
    requestId,
  );
  return jsonResponse({
    ok: true,
    data: { provider: cfg.provider, model: cfg.model, reply: result.reply },
  });
}

export default {
  async fetch(request: Request, env: RuntimeEnv): Promise<Response> {
    const url = new URL(request.url);
    const requestId = crypto.randomUUID().slice(0, 8);

    if (!url.pathname.startsWith("/api/")) {
      return env.ASSETS.fetch(request);
    }

    try {
      if (url.pathname === "/api/health" && request.method === "GET") {
        return jsonResponse({
          ok: true,
          appName: env.APP_NAME || "Paadam Akka",
          model: env.GEMINI_MODEL || PROVIDER_DEFAULTS.gemini.model,
          configured: Boolean(env.GEMINI_API_KEY?.trim()),
          pinRequired: Boolean(env.APP_ACCESS_PIN?.trim()),
        });
      }

      if (request.method !== "POST") {
        return jsonResponse({ ok: false, error: "Method not allowed." }, 405);
      }

      const configuredPin = env.APP_ACCESS_PIN?.trim();
      if (configuredPin) {
        const providedPin = (request.headers.get("X-Family-Pin") || "").trim();
        const validPin = providedPin ? await timingSafePinEqual(providedPin, configuredPin) : false;
        if (!validPin) {
          logEvent("info", "pin_rejected", { requestId, path: url.pathname });
          return jsonResponse(
            { ok: false, error: "Family PIN thappaa irukku ma. Parent settings-la correct PIN enter pannu.", code: "PIN_REQUIRED" },
            401,
          );
        }
      }

      const cfg = resolveProviderConfig(request, env);
      const body = await readBoundedJson(request);
      logEvent("info", "api_request", {
        requestId,
        path: url.pathname,
        provider: cfg.provider,
        model: cfg.model,
        subject: normalizeSubject(body.subject),
        usingCustomKey: Boolean(request.headers.get("X-Api-Key")),
      });

      switch (url.pathname) {
        case "/api/test-key":
          return await handleTestKey(cfg, requestId);
        case "/api/doubt":
          return await handleDoubt(body, cfg, requestId);
        case "/api/check-answer":
          return await handleCheckAnswer(body, cfg, requestId);
        case "/api/dictation":
          return await handleDictation(body, cfg, requestId);
        case "/api/quiz":
          return await handleQuiz(body, cfg, requestId);
        case "/api/extract-contents":
          return await handleExtractContents(body, cfg, requestId);
        default:
          return jsonResponse({ ok: false, error: "Endpoint not found." }, 404);
      }
    } catch (error) {
      if (error instanceof HttpError || error instanceof ProviderError) {
        return jsonResponse({ ok: false, error: error.message }, error.status);
      }
      logEvent("error", "unhandled_error", {
        requestId,
        path: url.pathname,
        error: error instanceof Error ? error.message : String(error),
      });
      return jsonResponse(
        { ok: false, error: "Chinna technical issue vandhirukku ma. Konjam neram kazhichu thiruppi try pannu." },
        500,
      );
    }
  },
} satisfies ExportedHandler<RuntimeEnv>;
