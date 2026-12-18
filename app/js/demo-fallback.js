// Gentle offline demo replies so the parent & student can try every feature
// right away even before setting GEMINI_API_KEY.

export function demoDoubt(subject, question) {
  if (subject === "tamil") {
    return {
      title: "Demo: Tamil lesson easy explanation",
      explanation:
        "Romba simple ma! Indha paadathula solla varra karuththu enna na — namma vaazhkkaila nalla seyalgalai konjam konjamaa pazhagikkum bodhu dhaan periya maatram varum. Key varthaigalai **porul** serthu padicha exam-la ezhudha romba easy-aa irukkum.",
      dailyLifeExample:
        "Veetula kaalaila kolam podum bodhu ovvoru pulliyaiyum nalla porumaiyaa inaiththa dhaan azhagaa varum la? Padippum apdi dhaan ma.",
      examKeywords: ["porul", "ilakkanam", "aasiyar peyar", "mayya karuththu"],
      quickCheckQuestion: "Unakku pidicha oru Tamil paadal variyai sollariyaa ma?",
      speechText:
        "ரொம்ப சிம்பிள் மா. இந்த பாடத்துல சொல்ல வர்ற கருத்து என்னன்னா, நம்ம வாழ்க்கையில நல்ல செயல்களை கொஞ்சம் கொஞ்சமா பழகிக்கும் போது தான் பெரிய மாற்றம் வரும். காலைல கோலம் போடுற மாதிரி பொறுமையா படிச்சா ஈஸியா புரியும்.",
      onTopic: true,
    };
  }

  return {
    title: `Demo: ${question ? question.slice(0, 40) : "Friction"} — easy-aa purinjikkalaam`,
    explanation:
      "Romba simple ma, **Friction** na rendu porul onna urasum bodhu, adhodaa movement-a konjam slow pannura oru force.\n\nExam-la ezhudhum bodhu indha 3 chinna points-a nyabagam vachukko:\n1. **Opposes relative motion** between **two surfaces in contact**\n2. Depends on the **nature (roughness) of surfaces**\n3. Helps us walk and brake, aana konjam wear and tear-um undaakkum",
    dailyLifeExample:
      "Namma ooru vazhiyaa oru example paarkalaam — smooth tar road-la cycle oattuna easy-aa pogum, aana pudhu mannu illa jalli road-la oattuna konjam kashtamaa irukkum la? Anga **friction** konjam adhigamaa irukku.",
    examKeywords: [
      "opposes relative motion",
      "two surfaces in contact",
      "roughness of surfaces",
      "static and sliding friction",
    ],
    quickCheckQuestion:
      "Chinna kelvi ma: rainy day-la bathroom floor-la slip aaguradhu friction adhigam naala yaa, kammi naala yaa?",
    speechText:
      "ரொம்ப சிம்பிள் மா. Friction னா ரெண்டு பொருள் ஒண்ணா உரசும் போது, அதோட movement ஐ slow பண்ணுற ஒரு force. Smooth tar road ல cycle ஓட்டுனா easy ஆ போகும், ஆனா மண்ணு road ல கொஞ்சம் கஷ்டமா இருக்கும். அங்க friction அதிகம்.",
    onTopic: true,
  };
}

export function demoCheckAnswer(answerText) {
  return {
    transcribedAnswer: answerText || "(Demo) Friction is a force that opposes motion.",
    verdict: "almost_there",
    scoreLabel: "2 / 3",
    praise:
      "Romba nalla try pannirukka ma! **'Opposes motion'** nu ezhudhinadhu super correct.",
    missingPoints: [
      "Rendu porul thottuttu irukkanum — **two surfaces in contact** nu sethukkko.",
      "Rough surface-la friction adhigam nu oru line kooda ezhudhinaa full mark kedaikkum.",
    ],
    gentleHint:
      "Kavalai padaadha ma — 'between ____ surfaces in ____' indha rendu varthai serthu innoru vaatti solli paarkalaamaa?",
    modelAnswer:
      "**Friction** is a contact force that **opposes the relative motion** between **two surfaces in contact**. It depends on the **roughness of the surfaces**.",
    speechText:
      "ரொம்ப நல்லா try பண்ணிருக்க மா! Opposes motion னு எழுதினது correct. இன்னும் ரெண்டு வார்த்தை, two surfaces in contact னு சேர்த்துகிட்டா full mark கிடைக்கும்.",
  };
}

export function demoDictationGenerate(subject, count = 5) {
  if (subject === "tamil") {
    return {
      intro: "Demo mode ma! Slow-aa ketu azhagaa ezhudhu, tension edhuvum vendaam.",
      speechLang: "ta-IN",
      items: [
        { word: "ஒற்றுமை", meaningTanglish: "Ellaarum onna serndhu irukkuradhu", sampleSentence: "ஒற்றுமை இருந்தால் எதையும் சாதிக்கலாம்." },
        { word: "வளர்ச்சி", meaningTanglish: "Munnetram / nalla growth", sampleSentence: "கல்வி ஒரு நாட்டின் வளர்ச்சிக்கு அடிப்படை." },
        { word: "பொறுமை", meaningTanglish: "Avasaram illama calm-aa irukkuradhu", sampleSentence: "பொறுமை எப்போதும் வெற்றி தரும்." },
        { word: "சுற்றுச்சூழல்", meaningTanglish: "Namma suttri irukkura iyarkai", sampleSentence: "சுற்றுச்சூழலை நாம் பாதுகாக்க வேண்டும்." },
        { word: "விவசாயம்", meaningTanglish: "Vayal velai / farming", sampleSentence: "தஞ்சாவூரில் விவசாயம் சிறப்பாக நடைபெறுகிறது." },
      ].slice(0, count),
    };
  }
  return {
    intro: "Demo mode ma! Ovvoru word-aiyum methuvaa ketu notebook-la ezhudhu — ready-aa?",
    speechLang: "en-IN",
    items: [
      { word: "friction", meaningTanglish: "Rendu surfaces urasum bodhu varra force", sampleSentence: "Friction helps our shoes grip the floor." },
      { word: "lubrication", meaningTanglish: "Oil pottu smooth aakkura process", sampleSentence: "Lubrication reduces friction in a bicycle chain." },
      { word: "roughness", meaningTanglish: "Smooth illama sorasorappa irukkuradhu", sampleSentence: "More roughness means more friction." },
      { word: "streamlined", meaningTanglish: "Fish / aeroplane maadhiri pointed shape", sampleSentence: "Boats have a streamlined shape to move easily." },
      { word: "inertia", meaningTanglish: "Maaramal irukkura tendency", sampleSentence: "Inertia keeps a moving ball rolling until stopped." },
    ].slice(0, count),
  };
}

export function demoDictationCheck(targets) {
  const results = targets.map((t, i) => ({
    target: t,
    written: i === 1 ? t.slice(0, -1) : t,
    status: i === 1 ? "close" : "correct",
    tip: i === 1 ? "Kitta vandhutta ma! Kadaisi letter-a oru vaatti gavanamaa paaru." : "Super exact spelling ma!",
  }));
  return {
    summary: "Demo check mudinjadhu ma! Romba nalla try pannirukka — 1 chinna spelling slip dhaan.",
    correctCount: Math.max(0, targets.length - 1),
    totalCount: targets.length,
    results,
    speechText: "சூப்பர் மா, ரொம்ப நல்லா எழுதிருக்க. ஒரே ஒரு சின்ன spelling மட்டும் திரும்ப பாத்துக்கலாம்.",
  };
}

export function demoQuiz() {
  return {
    intro: "Demo 5-question quiz ready ma! Calm-aa padichu option tap pannu.",
    questions: [
      {
        skillTag: "Remembering",
        question: "Friction always acts in which direction relative to motion?",
        options: ["Same direction", "Opposite direction", "Upward only", "No fixed direction"],
        correctIndex: 1,
        explanationTanglish: "Apdi dhaan ma — friction eppovum movement-ku **opposite direction**-la dhaan work pannum.",
      },
      {
        skillTag: "Understanding",
        question: "Why do we put oil on a squeaky bicycle chain?",
        options: ["To increase friction", "To reduce friction by lubrication", "To make it heavier", "To rust the metal"],
        correctIndex: 1,
        explanationTanglish: "Oil podradhu **lubrication** — adhu metal parts urasuradha kammi panni smooth-aa oada help pannum.",
      },
      {
        skillTag: "Applying",
        question: "On which surface will a cycle stop the fastest when brakes are applied?",
        options: ["Wet marble", "Ice sheet", "Rough gravel (jalli) road", "Oiled tile"],
        correctIndex: 2,
        explanationTanglish: "Jalli road romba rough la? Anga **friction** adhigam — so cycle seekiram nikkum.",
      },
      {
        skillTag: "Understanding",
        question: "Which type of friction is usually the smallest?",
        options: ["Static friction", "Sliding friction", "Rolling friction", "All are equal"],
        correctIndex: 2,
        explanationTanglish: "Wheels roll aagum bodhu urasal romba kammi — **rolling friction** dhaan smallest!",
      },
      {
        skillTag: "Applying",
        question: "Why are fish and aeroplanes shaped smoothly with pointed fronts?",
        options: ["To increase fluid drag", "To stay streamlined and reduce drag", "To sink faster", "Only for colour"],
        correctIndex: 1,
        explanationTanglish: "Thanni/kaathula smooth-aa poga **streamlined shape** use aagudhu, adhu **fluid friction (drag)** kammi pannum.",
      },
    ],
    flashcards: [
      { front: "Static Friction", backTanglish: "Resting porul-a move aagaama pudichu vachurukkura **friction**." },
      { front: "Sliding Friction", backTanglish: "Oru box-a tharaiyila ilukkum bodhu varra **sliding friction**." },
      { front: "Rolling Friction", backTanglish: "Wheels illa suitcase roller moolamaa varradhu — romba kammi **friction**!" },
      { front: "Lubricant", backTanglish: "Oil / grease / powder — urasal kammi pannura **lubrication** material." },
    ],
  };
}
