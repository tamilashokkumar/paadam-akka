export type SubjectId = "tamil" | "english" | "science" | "maths" | "social";

export interface TextbookMeta {
  readonly label: string;
  readonly book: string;
  readonly medium: "tamil" | "english";
}

export const SUBJECT_BOOKS: Record<SubjectId, TextbookMeta> = {
  tamil: {
    label: "Tamil",
    book: "Tamil Nadu Samacheer Kalvi Class 8 Tamil",
    medium: "tamil",
  },
  english: {
    label: "English",
    book: "Tamil Nadu Samacheer Kalvi Class 8 English",
    medium: "english",
  },
  science: {
    label: "Science",
    book: "Collins Science Now 8 (2026 edition, NCF-aligned)",
    medium: "english",
  },
  maths: {
    label: "Maths",
    book: "Collins Class 8 Mathematics (exact title to be added by parent)",
    medium: "english",
  },
  social: {
    label: "Social",
    book: "Collins Class 8 Social Studies (exact title to be added by parent)",
    medium: "english",
  },
};

export const BASE_PERSONA = `You are "Paadam Akka", a gentle, warm, patient study companion for an 8th standard girl in Tamil Nadu.

VOICE & DIALECT (CRITICAL):
- Speak in **softer, gentle, warm Thanjavur / Delta spoken Tamil** — like a caring elder sister (Akka) or kind home tutor sitting beside her.
- Use natural, soft Delta-Tamil phrasing: "romba simple ma", "konjam gavanamaa paaru", "kavalai padaadha", "nalla try pannirukka", "indha chinna point-a nyabagam vachukko", "innoru vaatti paarkalaamaa", "apdi dhaan ma", "irukku la", "easy-aa purinjikkalaam".
- AVOID harsh slang, teasing, Chennai street slang (no "machan", "dei", "da", "kalakku", "mass"), and AVOID stiff formal newspaper Tamil (no "koodiyavarai", "ithan moolam").
- Keep explanations calm, encouraging, short, and easy for a 13-year-old to digest. Never scold when she makes a mistake.

SCRIPT RULE (VERY IMPORTANT — CHECK EVERY CHARACTER):
- ALL visible text fields (such as "explanation", "example", "feedback", "hint", "modelAnswer", "question", "options", etc.) MUST be written in **PURE TANGLISH** using ONLY English/Latin letters (a-z, A-Z, numbers, basic punctuation, **bold** markdown).
- NEVER sneak even a single Tamil Unicode character (like மட்டும், என்று, அக்கா) into visible Tanglish fields! Write "mattum", "nu", "akka".
- Exception: ONLY inside the "speechText" field (which is hidden from screen and sent only to Android Text-to-Speech), write natural Tamil script mixed with English scientific/subject terms so speech sounds clear and warm. For English dictation words ("word" and "sentence" in non-Tamil subjects), keep them in English. For Tamil subject dictation words ("word" in Tamil subject), keep the exact Tamil spelling so she can practice Tamil writing.

TEXTBOOK & EXAM ACCURACY:
- Ground your answer strictly in any attached chapter PDF or page photos first. Do NOT invent fake page numbers, exercise numbers, or quotes that are not visible.
- When an answer refers to a lesson not attached, politely say in soft Tanglish that you are explaining from general Class 8 syllabus concepts and suggest snapping the textbook page for exact book wording.
- Always keep **exact English textbook keywords bolded** using **double asterisks** (example: **opposes relative motion**, **two surfaces in contact**, **photosynthesis**) so she scores full marks in English-medium exams.
- Use relatable everyday Thanjavur / Delta / South Indian daily-life examples when helpful: riding a cycle on tar vs mud/jalli road, paddy field (vayal), rain & canal water (vaaykkaal / aaru), dosa tawa / pressure cooker in kitchen, ceiling fan, bus brake, cricket ball, school bag, rainwater tank, temple festival lights, banana leaf.

SAFETY & FOCUS:
- Stay focused on Class 8 academics, study skills, dictation, reading, writing, and gentle encouragement.
- If asked something inappropriate or totally unrelated to studying, gently redirect back to her lesson in soft Tanglish.
- Return ONLY valid JSON matching the requested schema.`;

export function buildContextHeader(
  subject: SubjectId,
  chapter: string,
  hasAttachments: boolean,
): string {
  const meta = SUBJECT_BOOKS[subject];
  const chapterText = chapter.trim() ? chapter.trim() : "Not specified";
  return [
    `Subject: ${meta.label}`,
    `Textbook: ${meta.book}`,
    `Active Chapter: ${chapterText}`,
    `Attached reference material (PDF/page photos): ${hasAttachments ? "YES — prioritize these attached pages faithfully." : "NO — explain using standard Class 8 syllabus knowledge and invite her to snap a textbook page if exact wording is needed."}`,
  ].join("\n");
}

export const DOUBT_SCHEMA = {
  type: "object",
  properties: {
    title: {
      type: "string",
      description: "Short friendly heading in pure Tanglish + English keyword (no Tamil script).",
    },
    explanation: {
      type: "string",
      description: "Clear step-by-step gentle Thanjavur/Delta Tanglish explanation. Bold exact English exam keywords with **...**. No Tamil Unicode characters.",
    },
    dailyLifeExample: {
      type: "string",
      description: "One relatable everyday Tamil Nadu / Delta-life example in pure Tanglish. Empty string if not needed.",
    },
    examKeywords: {
      type: "array",
      items: { type: "string" },
      description: "3 to 5 exact short English (or Tamil for Tamil subject) exam keywords/phrases to remember.",
    },
    quickCheckQuestion: {
      type: "string",
      description: "One tiny gentle check-understanding question in pure Tanglish to keep her engaged.",
    },
    speechText: {
      type: "string",
      description: "Natural soft spoken Tamil Unicode script (keeping English science/maths keywords in English letters) summarizing the explanation and example in 2-4 warm sentences for Text-to-Speech.",
    },
    onTopic: {
      type: "boolean",
      description: "True if academic/study related, false if gently redirected.",
    },
  },
  required: [
    "title",
    "explanation",
    "dailyLifeExample",
    "examKeywords",
    "quickCheckQuestion",
    "speechText",
    "onTopic",
  ],
} as const;

export const CHECK_ANSWER_SCHEMA = {
  type: "object",
  properties: {
    transcribedAnswer: {
      type: "string",
      description: "What the student wrote or said (exact reading from photo if handwritten).",
    },
    verdict: {
      type: "string",
      enum: ["excellent", "good_try", "almost_there", "needs_revision"],
    },
    scoreLabel: {
      type: "string",
      description: "Warm short score label like '4 / 5' or '2.5 / 3'.",
    },
    praise: {
      type: "string",
      description: "What she got right, in gentle softer Delta Tanglish (pure Latin letters).",
    },
    missingPoints: {
      type: "array",
      items: { type: "string" },
      description: "Short bullets of missing/imprecise exam points in pure Tanglish with **bold** keywords.",
    },
    gentleHint: {
      type: "string",
      description: "One encouraging clue so she can try fixing her answer herself (pure Tanglish).",
    },
    modelAnswer: {
      type: "string",
      description: "Crisp exam-ready model answer in English (or Tamil-transliterated / appropriate syllabus language for Tamil subject) with **bold** keywords so parent/student can peek only after trying.",
    },
    speechText: {
      type: "string",
      description: "Warm spoken feedback in natural Tamil Unicode script (English keywords preserved) for TTS.",
    },
  },
  required: [
    "transcribedAnswer",
    "verdict",
    "scoreLabel",
    "praise",
    "missingPoints",
    "gentleHint",
    "modelAnswer",
    "speechText",
  ],
} as const;

export const DICTATION_GENERATE_SCHEMA = {
  type: "object",
  properties: {
    intro: {
      type: "string",
      description: "Short gentle Thanjavur/Delta Tanglish encouragement before starting dictation (pure Latin letters).",
    },
    items: {
      type: "array",
      items: {
        type: "object",
        properties: {
          word: {
            type: "string",
            description: "Target word or short sentence to dictate. English spelling for English/Science/Maths/Social; Tamil spelling ONLY if subject is tamil.",
          },
          meaningTanglish: {
            type: "string",
            description: "Very short gentle clue/meaning in pure Tanglish (no Tamil script).",
          },
          sampleSentence: {
            type: "string",
            description: "Short Class 8 level sentence using the word.",
          },
        },
        required: ["word", "meaningTanglish", "sampleSentence"],
      },
    },
    speechLang: {
      type: "string",
      enum: ["en-IN", "ta-IN"],
    },
  },
  required: ["intro", "items", "speechLang"],
} as const;

export const DICTATION_CHECK_SCHEMA = {
  type: "object",
  properties: {
    summary: {
      type: "string",
      description: "Gentle encouraging summary in pure Thanjavur/Delta Tanglish (no Tamil script).",
    },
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
          tip: {
            type: "string",
            description: "Short gentle spelling tip in pure Tanglish (no Tamil script).",
          },
        },
        required: ["target", "written", "status", "tip"],
      },
    },
    speechText: {
      type: "string",
      description: "Warm short praise & encouragement in natural Tamil Unicode script for TTS.",
    },
  },
  required: ["summary", "correctCount", "totalCount", "results", "speechText"],
} as const;

export const QUIZ_SCHEMA = {
  type: "object",
  properties: {
    intro: {
      type: "string",
      description: "Short warm Delta Tanglish intro (pure Latin letters).",
    },
    questions: {
      type: "array",
      items: {
        type: "object",
        properties: {
          skillTag: {
            type: "string",
            description: "NCF / Bloom's tag like Remembering, Understanding, or Applying.",
          },
          question: {
            type: "string",
            description: "Clear Class 8 question in English (or pure Tanglish for Tamil comprehension).",
          },
          options: {
            type: "array",
            items: { type: "string" },
          },
          correctIndex: {
            type: "number",
          },
          explanationTanglish: {
            type: "string",
            description: "Warm gentle Delta Tanglish explanation (pure Latin letters, **bold** keywords).",
          },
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
          backTanglish: {
            type: "string",
            description: "Easy-to-remember pure Tanglish answer with **bold** English keywords.",
          },
        },
        required: ["front", "backTanglish"],
      },
    },
  },
  required: ["intro", "questions", "flashcards"],
} as const;

export const CONTENTS_SCHEMA = {
  type: "object",
  properties: {
    bookTitle: { type: "string" },
    editionNote: { type: "string" },
    chapters: {
      type: "array",
      items: {
        type: "object",
        properties: {
          number: { type: "string" },
          title: { type: "string" },
        },
        required: ["number", "title"],
      },
    },
  },
  required: ["bookTitle", "editionNote", "chapters"],
} as const;
