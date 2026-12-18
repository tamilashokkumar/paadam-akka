// Browser-side direct AI fallback used ONLY when the Cloudflare Worker (/api/*)
// is not running (e.g., static preview at http://127.0.0.1:8787) and the user
// enters an API key in Books -> AI Provider & API Key.

export const PROVIDER_PRESETS = {
  gemini: {
    label: "Gemini API (Google AI Studio)",
    model: "gemini-3.8-flash",
    baseUrl: "https://generativelanguage.googleapis.com",
    hint: "Best all-in-one: free tier, native Tamil/Tanglish, photos & PDFs.",
  },
  openrouter: {
    label: "OpenRouter (Free & Paid Models)",
    model: "openrouter/free",
    baseUrl: "https://openrouter.ai/api/v1",
    hint: "One key for many models. Use openrouter/free or any VLM model ID.",
  },
  openai: {
    label: "OpenAI (GPT)",
    model: "gpt-4o-mini",
    baseUrl: "https://api.openai.com/v1",
    hint: "Strong Tamil/Tanglish & handwriting. Requires paid OpenAI API balance.",
  },
  groq: {
    label: "Groq (Fast Free Tier)",
    model: "meta-llama/llama-4-scout-17b-16e-instruct",
    baseUrl: "https://api.groq.com/openai/v1",
    hint: "Fast responses. Works best with text & photos (not full PDFs).",
  },
  anthropic: {
    label: "Anthropic (Claude)",
    model: "claude-sonnet-4-20250514",
    baseUrl: "https://api.anthropic.com",
    hint: "Very gentle explanations & vision. Requires paid Anthropic API balance.",
  },
  custom: {
    label: "Custom (OpenAI-Compatible)",
    model: "",
    baseUrl: "",
    hint: "Enter any HTTPS OpenAI-compatible Base URL and model name.",
  },
};

const PERSONA = `You are "Paadam Akka", a gentle, warm, patient study companion for an 8th standard girl in Tamil Nadu.
- Speak in softer, warm Thanjavur / Delta spoken Tamil — like a caring elder sister (Akka). Avoid harsh slang or formal newspaper Tamil.
- ALL visible text fields MUST be PURE TANGLISH using ONLY English/Latin letters (NO Tamil Unicode characters inside visible fields!). Exception: "speechText" uses natural Tamil Unicode script mixed with English keywords for TTS, and Tamil-subject dictation "word" uses Tamil spelling.
- Bold exact English exam keywords with **double asterisks** (e.g., **opposes relative motion**).
- Use relatable everyday Thanjavur/Delta life examples (cycle on tar vs mud road, paddy field/vayal, rain/canal water, dosa tawa/cooker, ceiling fan, bus brake).
- Ground strictly in any attached PDF/photos. Return ONLY valid JSON matching the schema.`;

const SCHEMAS = {
  "/api/test-key": {
    type: "object",
    properties: { reply: { type: "string" } },
    required: ["reply"],
  },
  "/api/doubt": {
    type: "object",
    properties: {
      title: { type: "string" },
      explanation: { type: "string" },
      dailyLifeExample: { type: "string" },
      examKeywords: { type: "array", items: { type: "string" } },
      quickCheckQuestion: { type: "string" },
      speechText: { type: "string" },
      onTopic: { type: "boolean" },
    },
    required: ["title", "explanation", "dailyLifeExample", "examKeywords", "quickCheckQuestion", "speechText", "onTopic"],
  },
  "/api/check-answer": {
    type: "object",
    properties: {
      transcribedAnswer: { type: "string" },
      verdict: { type: "string", enum: ["excellent", "good_try", "almost_there", "needs_revision"] },
      scoreLabel: { type: "string" },
      praise: { type: "string" },
      missingPoints: { type: "array", items: { type: "string" } },
      gentleHint: { type: "string" },
      modelAnswer: { type: "string" },
      speechText: { type: "string" },
    },
    required: ["transcribedAnswer", "verdict", "scoreLabel", "praise", "missingPoints", "gentleHint", "modelAnswer", "speechText"],
  },
  "/api/dictation-generate": {
    type: "object",
    properties: {
      intro: { type: "string" },
      speechLang: { type: "string", enum: ["en-IN", "ta-IN"] },
      items: {
        type: "array",
        items: {
          type: "object",
          properties: {
            word: { type: "string" },
            meaningTanglish: { type: "string" },
            sampleSentence: { type: "string" },
          },
          required: ["word", "meaningTanglish", "sampleSentence"],
        },
      },
    },
    required: ["intro", "items", "speechLang"],
  },
  "/api/dictation-check": {
    type: "object",
    properties: {
      summary: { type: "string" },
      correctCount: { type: "number" },
      totalCount: { type: "number" },
      results: {
        type: "array",
        items: {
          type: "object",
          properties: {
            target: { type: "string" },
            written: { type: "string" },
            status: { type: "string", enum: ["correct", "close", "retry"] },
            tip: { type: "string" },
          },
          required: ["target", "written", "status", "tip"],
        },
      },
      speechText: { type: "string" },
    },
    required: ["summary", "correctCount", "totalCount", "results", "speechText"],
  },
  "/api/quiz": {
    type: "object",
    properties: {
      intro: { type: "string" },
      questions: {
        type: "array",
        items: {
          type: "object",
          properties: {
            skillTag: { type: "string" },
            question: { type: "string" },
            options: { type: "array", items: { type: "string" } },
            correctIndex: { type: "number" },
            explanationTanglish: { type: "string" },
          },
          required: ["skillTag", "question", "options", "correctIndex", "explanationTanglish"],
        },
      },
      flashcards: {
        type: "array",
        items: {
          type: "object",
          properties: {
            front: { type: "string" },
            backTanglish: { type: "string" },
          },
          required: ["front", "backTanglish"],
        },
      },
    },
    required: ["intro", "questions", "flashcards"],
  },
  "/api/extract-contents": {
    type: "object",
    properties: {
      bookTitle: { type: "string" },
      editionNote: { type: "string" },
      chapters: {
        type: "array",
        items: {
          type: "object",
          properties: { number: { type: "string" }, title: { type: "string" } },
          required: ["number", "title"],
        },
      },
    },
    required: ["bookTitle", "editionNote", "chapters"],
  },
};

function parseJson(rawText) {
  const cleaned = String(rawText || "").trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "").trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    const start = cleaned.indexOf("{");
    const end = cleaned.lastIndexOf("}");
    if (start >= 0 && end > start) return JSON.parse(cleaned.slice(start, end + 1));
    throw new Error("Reply JSON format-la varala ma. Vera model try pannunga.");
  }
}

function buildUserPrompt(path, body) {
  const subject = body.subject || "science";
  const chapter = body.chapter || "Not specified";
  const header = `Subject: ${subject}\nActive Chapter: ${chapter}\nAttachments: ${(body.attachments || []).length > 0 ? "YES" : "NO"}`;

  if (path === "/api/test-key") {
    return { schemaKey: path, text: "Say one warm 6-word greeting in pure Tanglish inside { \"reply\": \"...\" }." };
  }
  if (path === "/api/doubt") {
    return {
      schemaKey: path,
      text: `${header}\nStyle: ${body.styleMode || "explain"}\nDoubt: ${body.question || "Explain the main concept on the attached textbook page gently in softer Delta Tanglish."}`,
    };
  }
  if (path === "/api/check-answer") {
    return {
      schemaKey: path,
      text: `${header}\nCheck answer out of ${body.maxMarks || 3} marks.\nQuestion: ${body.question || "Infer from photo/answer."}\nAnswer: ${body.answer || "Read handwritten photo carefully."}`,
    };
  }
  if (path === "/api/dictation") {
    if (body.action === "check") {
      return {
        schemaKey: "/api/dictation-check",
        text: `${header}\nCheck dictation spelling word by word against:\n${(body.targets || []).map((w, i) => `${i + 1}. ${w}`).join("\n")}\nWritten: ${body.writtenText || "Read handwritten sheet photo."}`,
      };
    }
    return {
      schemaKey: "/api/dictation-generate",
      text: `${header}\nCreate ${body.count || 5} ${body.dictType || "words"} for dictation practice. ${subject === "tamil" ? "Use Tamil script for word and set speechLang to ta-IN." : "Use English for word and set speechLang to en-IN."}`,
    };
  }
  if (path === "/api/quiz") {
    return {
      schemaKey: path,
      text: `${header}\nCreate 5 MCQs (4 options, correctIndex 0-3, Bloom's skillTag) + 4 flashcards. Focus: ${body.topicNote || chapter}.`,
    };
  }
  return {
    schemaKey: "/api/extract-contents",
    text: `Extract exact chapter numbers and titles in order from the attached Table of Contents page for ${subject}.`,
  };
}

async function readUpstreamError(res, provider) {
  let detail = "";
  try {
    const json = await res.json();
    detail = json?.error?.message || json?.message || "";
  } catch {
    detail = (await res.text().catch(() => "")).slice(0, 180);
  }
  const cleanDetail = String(detail).replace(/\s+/g, " ").trim().slice(0, 200);
  if (res.status === 402) {
    return new Error(
      `${provider} error (402 Payment Required): ${cleanDetail || "Linked billing/prepay balance is empty."} Free Tier key venumna billing link illadha pudhu Google AI Studio project-la key create pannunga (or switch Provider to OpenRouter -> openrouter/free).`,
    );
  }
  return new Error(
    `${provider} error (${res.status}): ${cleanDetail || "Key/model check pannunga."}`,
  );
}

async function fetchWithTimeout(url, options, timeoutMs = 45000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } catch (err) {
    if (err?.name === "AbortError") {
      throw new Error("Response 45s mela edukkudhu — server busy-aa irukkalaam. Model chip-la gemini-3.5-flash-lite try pannunga, illa OpenRouter switch pannunga.");
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

export async function callDirectAi(apiCfg, path, body) {
  const provider = apiCfg.provider || "gemini";
  const preset = PROVIDER_PRESETS[provider] || PROVIDER_PRESETS.gemini;
  const apiKey = (apiCfg.apiKey || "").trim();
  const model = (apiCfg.model || preset.model || "").trim();
  const baseUrl = (apiCfg.baseUrl || preset.baseUrl || "").trim().replace(/\/+$/, "");

  if (!apiKey) throw new Error("API key empty-aa irukku. Books -> AI API Settings-la enter pannunga.");
  if (!model) throw new Error("Model name empty-aa irukku. Books -> AI API Settings-la enter pannunga.");

  const { schemaKey, text } = buildUserPrompt(path, body);
  const schema = SCHEMAS[schemaKey];
  const attachments = body.attachments || [];

  try {
    if (provider === "gemini") {
      const parts = [{ text }];
      for (const att of attachments) {
        parts.push({ inline_data: { mime_type: att.mimeType, data: att.base64 } });
      }
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
      const isModernGemini = /^gemini-[34]/i.test(model);
      // Avoid responseJsonSchema constrained decoding (known 20s+ TTFB stall on gemini-3.8-flash);
      // use JSON mode + schema guidance in system_instruction instead.
      const systemWithSchema = `${PERSONA}\n\nIMPORTANT: Return ONLY a single valid JSON object matching this exact schema (no markdown fences, no extra prose):\n${JSON.stringify(schema)}`;
      const generationConfig = {
        responseMimeType: "application/json",
        temperature: 0.4,
      };
      if (isModernGemini) {
        generationConfig.thinkingConfig = { thinkingLevel: "low" };
      }
      const reqBody = {
        system_instruction: { parts: [{ text: systemWithSchema }] },
        contents: [{ role: "user", parts }],
        generationConfig,
      };
      let res = await fetchWithTimeout(url, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
        body: JSON.stringify(reqBody),
      });
      if (!res.ok && res.status === 400 && isModernGemini) {
        const cloneText = await res.clone().text().catch(() => "");
        if (/thinking/i.test(cloneText)) {
          delete reqBody.generationConfig.thinkingConfig;
          res = await fetchWithTimeout(url, {
            method: "POST",
            headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
            body: JSON.stringify(reqBody),
          });
        }
      }
      if (!res.ok) throw await readUpstreamError(res, "Gemini");
      const data = await res.json();
      const outParts = data.candidates?.[0]?.content?.parts || [];
      const textPart = outParts.find((p) => !p.thought && typeof p.text === "string");
      return parseJson(textPart?.text);
    }

    if (provider === "anthropic") {
      const content = [];
      for (const att of attachments) {
        content.push(
          att.mimeType === "application/pdf"
            ? { type: "document", source: { type: "base64", media_type: att.mimeType, data: att.base64 } }
            : { type: "image", source: { type: "base64", media_type: att.mimeType, data: att.base64 } },
        );
      }
      content.push({ type: "text", text });
      const res = await fetchWithTimeout("https://api.anthropic.com/v1/messages", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-api-key": apiKey,
          "anthropic-version": "2023-06-01",
          "anthropic-dangerous-direct-browser-access": "true",
        },
        body: JSON.stringify({
          model,
          max_tokens: 2048,
          temperature: 0.4,
          system: `${PERSONA}\nReturn ONLY valid JSON matching:\n${JSON.stringify(schema)}`,
          messages: [{ role: "user", content }],
        }),
      });
      if (!res.ok) throw await readUpstreamError(res, "Anthropic");
      const data = await res.json();
      const raw = (data.content || []).filter((b) => b.type === "text").map((b) => b.text).join("");
      return parseJson(raw);
    }

    if (!baseUrl.startsWith("https://")) {
      throw new Error("Base URL https:// la start aaganum.");
    }
    const content = [{ type: "text", text }];
    for (const att of attachments) {
      if (att.mimeType === "application/pdf") {
        if (provider === "groq") throw new Error("Groq PDF support pannala. Page photo snap pannunga ma.");
        content.push({
          type: "file",
          file: { filename: att.label || "chapter.pdf", file_data: `data:application/pdf;base64,${att.base64}` },
        });
      } else {
        content.push({ type: "image_url", image_url: { url: `data:${att.mimeType};base64,${att.base64}` } });
      }
    }
    const headers = { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` };
    if (provider === "openrouter") headers["X-Title"] = "Paadam Akka";

    const res = await fetchWithTimeout(`${baseUrl}/chat/completions`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        model,
        temperature: 0.4,
        response_format: { type: "json_object" },
        messages: [
          { role: "system", content: `${PERSONA}\nReturn ONLY valid JSON matching:\n${JSON.stringify(schema)}` },
          { role: "user", content: attachments.length ? content : text },
        ],
      }),
    });
    if (!res.ok) throw await readUpstreamError(res, provider);
    const data = await res.json();
    const msg = data.choices?.[0]?.message?.content;
    const raw = Array.isArray(msg) ? msg.map((p) => p.text || "").join("") : msg;
    return parseJson(raw);
  } catch (err) {
    if (err instanceof TypeError) {
      throw new Error("Browser CORS block panniduchu — Cloudflare Worker deploy pannaa ella provider-um smooth-aa work aagum.");
    }
    throw err;
  }
}
