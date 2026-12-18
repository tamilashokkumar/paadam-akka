export type ProviderId =
  | "gemini"
  | "openrouter"
  | "openai"
  | "groq"
  | "anthropic"
  | "custom";

export interface ProviderConfig {
  readonly provider: ProviderId;
  readonly apiKey: string;
  readonly model: string;
  readonly baseUrl: string;
}

export interface AttachmentInput {
  readonly mimeType: string;
  readonly base64: string;
  readonly label?: string;
}

export interface ContentTurn {
  readonly role: "user" | "model";
  readonly text: string;
  readonly attachments?: AttachmentInput[];
}

export const PROVIDER_DEFAULTS: Record<ProviderId, { model: string; baseUrl: string }> = {
  gemini: {
    model: "gemini-3.8-flash",
    baseUrl: "https://generativelanguage.googleapis.com",
  },
  openrouter: {
    model: "openrouter/free",
    baseUrl: "https://openrouter.ai/api/v1",
  },
  openai: {
    model: "gpt-4o-mini",
    baseUrl: "https://api.openai.com/v1",
  },
  groq: {
    model: "meta-llama/llama-4-scout-17b-16e-instruct",
    baseUrl: "https://api.groq.com/openai/v1",
  },
  anthropic: {
    model: "claude-sonnet-4-20250514",
    baseUrl: "https://api.anthropic.com",
  },
  custom: {
    model: "",
    baseUrl: "",
  },
};

export const ALLOWED_PROVIDERS = new Set<ProviderId>([
  "gemini",
  "openrouter",
  "openai",
  "groq",
  "anthropic",
  "custom",
]);

export class ProviderError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export function normalizeProviderId(raw: unknown): ProviderId {
  if (typeof raw === "string" && ALLOWED_PROVIDERS.has(raw as ProviderId)) {
    return raw as ProviderId;
  }
  return "gemini";
}

// Guard against SSRF when a user enters a custom OpenAI-compatible base URL
export function validateSafeBaseUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim().replace(/\/+$/, "");
  if (!trimmed) {
    throw new ProviderError(400, "Custom provider-ku HTTPS Base URL enter pannunga.");
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new ProviderError(400, "Base URL format sariyaa illa (https://... nu start aaganum).");
  }
  if (parsed.protocol !== "https:") {
    throw new ProviderError(400, "Security kaaga custom Base URL https:// la dhaan irukkanum.");
  }
  const host = parsed.hostname.toLowerCase();
  const isPrivateHost =
    host === "localhost" ||
    host === "metadata.google.internal" ||
    host.endsWith(".local") ||
    host === "::1" ||
    host.startsWith("127.") ||
    host.startsWith("10.") ||
    host.startsWith("192.168.") ||
    host.startsWith("169.254.") ||
    /^172\.(1[6-9]|2\d|3[0-1])\./.test(host);
  if (isPrivateHost) {
    throw new ProviderError(400, "Private/local Base URL allow panna mudiyaadhu.");
  }
  return parsed.toString().replace(/\/+$/, "");
}

function stripJsonFences(text: string): string {
  const trimmed = text.trim();
  if (trimmed.startsWith("```")) {
    return trimmed.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "").trim();
  }
  return trimmed;
}

function parseModelJson<T>(rawText: string): T {
  const cleaned = stripJsonFences(rawText);
  try {
    return JSON.parse(cleaned) as T;
  } catch {
    const start = cleaned.indexOf("{");
    const end = cleaned.lastIndexOf("}");
    if (start >= 0 && end > start) {
      return JSON.parse(cleaned.slice(start, end + 1)) as T;
    }
    throw new ProviderError(502, "Reply JSON format-la varala ma. Vera model try pannunga illa thiruppi kelunga.");
  }
}

function logUpstreamError(provider: ProviderId, model: string, status: number, snippet: string, requestId: string): void {
  console.error(
    JSON.stringify({
      level: "error",
      event: "ai_upstream_error",
      ts: new Date().toISOString(),
      requestId,
      provider,
      model,
      status,
      snippet: snippet.slice(0, 260),
    }),
  );
}

function extractDetail(snippet: string): string {
  try {
    const parsed = JSON.parse(snippet) as { error?: { message?: string }; message?: string };
    return String(parsed?.error?.message || parsed?.message || "").replace(/\s+/g, " ").trim().slice(0, 180);
  } catch {
    return "";
  }
}

function friendlyUpstreamError(provider: ProviderId, status: number, snippet = ""): ProviderError {
  const detail = extractDetail(snippet);
  if (status === 401 || status === 403) {
    return new ProviderError(401, `${provider} API key reject aayiduchu${detail ? ` (${detail})` : ""}. Books -> AI API Settings-la key check pannunga.`);
  }
  if (status === 402) {
    return new ProviderError(
      402,
      `${provider} 402 Payment Required${detail ? `: ${detail}` : ""}. Linked billing/prepay balance empty — unbilled Free Tier Google AI Studio project-la key edukkaalam (or try OpenRouter -> openrouter/free).`,
    );
  }
  if (status === 429) {
    return new ProviderError(429, "Konjam busy / rate limit vandhirukku ma. Oru nimisham kazhichu try pannunga.");
  }
  if (status === 404) {
    return new ProviderError(404, `Indha model name (${provider}) find panna mudiyala${detail ? `: ${detail}` : ""}. Settings-la model ID check pannunga.`);
  }
  return new ProviderError(502, `${provider} API error (${status})${detail ? `: ${detail}` : ""}. Settings check pannitu thiruppi try pannunga.`);
}

async function fetchWithTimeout(url: string, init: RequestInit, timeoutMs = 45000): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } catch (err) {
    if (err instanceof Error && err.name === "AbortError") {
      throw new ProviderError(
        504,
        "Response 45s mela edukkudhu — server busy-aa irukkalaam. gemini-3.5-flash-lite illa OpenRouter try pannunga.",
      );
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

async function callGemini<T>(
  cfg: ProviderConfig,
  systemText: string,
  turns: ContentTurn[],
  schema: Record<string, unknown>,
  requestId: string,
): Promise<T> {
  const model = cfg.model || PROVIDER_DEFAULTS.gemini.model;
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;

  const contents = turns.map((turn) => {
    const parts: Array<Record<string, unknown>> = [{ text: turn.text }];
    for (const att of turn.attachments || []) {
      if (att.label) parts.push({ text: `[Attached reference: ${att.label}]` });
      parts.push({
        inline_data: { mime_type: att.mimeType, data: att.base64 },
      });
    }
    return { role: turn.role, parts };
  });

  const isModernGemini = /^gemini-[34]/i.test(model);
  // Avoid responseJsonSchema constrained decoding (known 20s+ TTFB stall on gemini-3.8-flash);
  // use JSON mode + schema guidance in system_instruction instead.
  const systemWithSchema = `${systemText}\n\nIMPORTANT: Return ONLY a single valid JSON object matching this exact schema (no markdown fences, no extra prose):\n${JSON.stringify(schema)}`;
  const generationConfig: Record<string, unknown> = {
    responseMimeType: "application/json",
    temperature: 0.4,
  };
  if (isModernGemini) {
    generationConfig.thinkingConfig = { thinkingLevel: "low" };
  }

  const reqPayload = {
    system_instruction: { parts: [{ text: systemWithSchema }] },
    contents,
    generationConfig,
  };

  let response = await fetchWithTimeout(endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-goog-api-key": cfg.apiKey,
    },
    body: JSON.stringify(reqPayload),
  });

  if (!response.ok && response.status === 400 && isModernGemini) {
    const cloneText = await response.clone().text().catch(() => "");
    if (/thinking/i.test(cloneText)) {
      delete generationConfig.thinkingConfig;
      response = await fetchWithTimeout(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": cfg.apiKey,
        },
        body: JSON.stringify(reqPayload),
      });
    }
  }

  if (!response.ok) {
    const errText = await response.text();
    logUpstreamError("gemini", model, response.status, errText, requestId);
    throw friendlyUpstreamError("gemini", response.status, errText);
  }

  const data = (await response.json()) as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string; thought?: boolean }> } }>;
  };
  const outParts = data.candidates?.[0]?.content?.parts || [];
  const rawText = outParts.find((p) => !p.thought && typeof p.text === "string")?.text;
  if (!rawText) {
    throw new ProviderError(502, "Reply clear-aa varala ma. Photo bright-aa eduthu thiruppi anuppu.");
  }
  return parseModelJson<T>(rawText);
}

async function callOpenAiCompatible<T>(
  cfg: ProviderConfig,
  systemText: string,
  turns: ContentTurn[],
  schema: Record<string, unknown>,
  requestId: string,
): Promise<T> {
  const defaults = PROVIDER_DEFAULTS[cfg.provider];
  const baseUrl =
    cfg.provider === "custom"
      ? validateSafeBaseUrl(cfg.baseUrl)
      : (cfg.baseUrl ? validateSafeBaseUrl(cfg.baseUrl) : defaults.baseUrl);
  const model = cfg.model || defaults.model;
  if (!model) {
    throw new ProviderError(400, "Model name empty-aa irukku. Settings-la model ID enter pannunga.");
  }

  const systemWithSchema = `${systemText}\n\nIMPORTANT: Return ONLY a single valid JSON object matching this exact JSON Schema (no markdown fences, no extra prose):\n${JSON.stringify(schema)}`;

  const messages: Array<Record<string, unknown>> = [{ role: "system", content: systemWithSchema }];
  for (const turn of turns) {
    const role = turn.role === "model" ? "assistant" : "user";
    const atts = turn.attachments || [];
    if (!atts.length) {
      messages.push({ role, content: turn.text });
      continue;
    }
    const content: Array<Record<string, unknown>> = [{ type: "text", text: turn.text }];
    for (const att of atts) {
      if (att.label) content.push({ type: "text", text: `[Attached reference: ${att.label}]` });
      if (att.mimeType === "application/pdf") {
        if (cfg.provider === "groq") {
          throw new ProviderError(400, "Groq direct PDF upload support pannala ma. Page photo snap pannunga illa Gemini / OpenRouter use pannunga.");
        }
        content.push({
          type: "file",
          file: {
            filename: att.label || "chapter.pdf",
            file_data: `data:application/pdf;base64,${att.base64}`,
          },
        });
      } else {
        content.push({
          type: "image_url",
          image_url: { url: `data:${att.mimeType};base64,${att.base64}` },
        });
      }
    }
    messages.push({ role, content });
  }

  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    Authorization: `Bearer ${cfg.apiKey}`,
  };
  if (cfg.provider === "openrouter") {
    headers["X-Title"] = "Paadam Akka";
  }

  const response = await fetchWithTimeout(`${baseUrl}/chat/completions`, {
    method: "POST",
    headers,
    body: JSON.stringify({
      model,
      messages,
      temperature: 0.4,
      response_format: { type: "json_object" },
    }),
  });

  if (!response.ok) {
    const errText = await response.text();
    logUpstreamError(cfg.provider, model, response.status, errText, requestId);
    throw friendlyUpstreamError(cfg.provider, response.status, errText);
  }

  const data = (await response.json()) as {
    choices?: Array<{ message?: { content?: string | Array<{ text?: string }> } }>;
  };
  const msgContent = data.choices?.[0]?.message?.content;
  const rawText = Array.isArray(msgContent)
    ? msgContent.map((p) => p.text || "").join("")
    : msgContent || "";
  if (!rawText) {
    throw new ProviderError(502, "Reply empty-aa vandhirukku ma. Thiruppi try pannunga.");
  }
  return parseModelJson<T>(rawText);
}

async function callAnthropic<T>(
  cfg: ProviderConfig,
  systemText: string,
  turns: ContentTurn[],
  schema: Record<string, unknown>,
  requestId: string,
): Promise<T> {
  const model = cfg.model || PROVIDER_DEFAULTS.anthropic.model;
  const systemWithSchema = `${systemText}\n\nIMPORTANT: Return ONLY a single valid JSON object matching this exact JSON Schema (no markdown fences, no extra prose):\n${JSON.stringify(schema)}`;

  const messages = turns.map((turn) => {
    const role = turn.role === "model" ? "assistant" : "user";
    const atts = turn.attachments || [];
    if (!atts.length) {
      return { role, content: turn.text };
    }
    const content: Array<Record<string, unknown>> = [];
    for (const att of atts) {
      if (att.label) content.push({ type: "text", text: `[Attached reference: ${att.label}]` });
      if (att.mimeType === "application/pdf") {
        content.push({
          type: "document",
          source: { type: "base64", media_type: "application/pdf", data: att.base64 },
        });
      } else {
        content.push({
          type: "image",
          source: { type: "base64", media_type: att.mimeType, data: att.base64 },
        });
      }
    }
    content.push({ type: "text", text: turn.text });
    return { role, content };
  });

  const response = await fetchWithTimeout("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": cfg.apiKey,
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify({
      model,
      max_tokens: 2048,
      temperature: 0.4,
      system: systemWithSchema,
      messages,
    }),
  });

  if (!response.ok) {
    const errText = await response.text();
    logUpstreamError("anthropic", model, response.status, errText, requestId);
    throw friendlyUpstreamError("anthropic", response.status, errText);
  }

  const data = (await response.json()) as {
    content?: Array<{ type?: string; text?: string }>;
  };
  const rawText = (data.content || [])
    .filter((b) => b.type === "text" && b.text)
    .map((b) => b.text)
    .join("");
  if (!rawText) {
    throw new ProviderError(502, "Claude reply empty-aa vandhirukku ma. Thiruppi try pannunga.");
  }
  return parseModelJson<T>(rawText);
}

export async function callAiStructured<T>(
  cfg: ProviderConfig,
  systemText: string,
  turns: ContentTurn[],
  schema: Record<string, unknown>,
  requestId: string,
): Promise<T> {
  if (!cfg.apiKey) {
    throw new ProviderError(503, "API key innum set pannala. Books -> AI API Settings-la key enter pannunga.");
  }
  if (cfg.provider === "gemini") {
    return callGemini<T>(cfg, systemText, turns, schema, requestId);
  }
  if (cfg.provider === "anthropic") {
    return callAnthropic<T>(cfg, systemText, turns, schema, requestId);
  }
  return callOpenAiCompatible<T>(cfg, systemText, turns, schema, requestId);
}
