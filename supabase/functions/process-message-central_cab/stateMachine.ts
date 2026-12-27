// ============================================================================
// Ceylon Central Cabs & Delivery - Main Finite State Machine (FSM)
// Strict Conversational Booking Orchestrator with Modular Category Sub-Files
// ============================================================================

import { PricingSettings, normalizeVehicleKey } from "./pricingEngine.ts";
import { CabSystemSettings } from "./adminHandler.ts";
import {
  SupportedLanguage,
  detectLanguageSelection,
  detectServiceCategory,
  detectRentVehicleCategory,
  detectDeliveryCategory,
  detectDeliveryVehicle,
  isAffirmativeInput,
  isNegativeInput,
  isCancelCommand,
  isHomeOrResetInput,
  isResetChoice,
  isHelpChoice,
  getLanguagePoll,
  getCategoryPoll,
  getDestinationTypePoll,
  getRentVehiclePoll,
  getDriverVehicleTypePoll,
  getDeliveryCategoryPoll,
  getPostBookingPoll,
  getStepPromptText,
} from "./i18n.ts";
import { BotSessionState, StepProcessResult, PollPayload } from "./flows/types.ts";
import { handleCabFlowStep } from "./flows/cabFlow.ts";
import { handleDeliveryFlowStep } from "./flows/deliveryFlow.ts";
import { handleRentFlowStep } from "./flows/rentFlow.ts";
import { handleDriverHireFlowStep } from "./flows/driverHireFlow.ts";
import { handleFaqFlowStep, queryFaqsAndAi, getStepPollForCurrentStep } from "./flows/faqFlow.ts";
import { handleCancelFlowStep, startCancelFlow } from "./flows/cancelFlow.ts";
import { extractNaturalDate, extractNaturalTime } from "./flows/dateExtractor.ts";

export type { BotSessionState, StepProcessResult, PollPayload };

function isExpectedStepAnswer(
  flow: string,
  step: string,
  trimmed: string,
  data: any,
  pricingSettings: PricingSettings
): boolean {
  if (isHomeOrResetInput(trimmed)) return true;
  // If the user input is detected as an inquiry/question, it should NOT be treated as a step answer
  if (isPossibleQuestion(trimmed)) return false;
  const lower = trimmed.toLowerCase();

  // Digit menu selections: e.g. "1", "2", "1. Car", "2. Van", "1 - One way"
  if (/^\s*\d+[\.\)\s-]/.test(lower) || /^\s*\d+\s*$/.test(lower)) {
    return true;
  }

  if (flow === "CAB_FLOW") {
    if (step === "CAB_DESTINATION_CHOICE") {
      if (
        lower === "1" || lower.startsWith("1.") || lower.includes("single") || lower.includes("එක්") || lower.includes("තනි") || lower.includes("ஒரு") ||
        lower === "2" || lower.startsWith("2.") || lower.includes("multiple") || lower.includes("multi") || lower.includes("stops") || lower.includes("tour") || lower.includes("කිහිපයක") || lower.includes("பல")
      ) return true;
    } else if (step === "CAB_STOP_COUNT") {
      if (/\d+/.test(trimmed)) return true;
    } else if (step === "CAB_MULTI_STOP_COLLECT") {
      if (
        /https?:\/\/(?:maps\.google\.com|goo\.gl\/maps|maps\.app\.goo\.gl|www\.google\.com\/maps|google\.com\/maps|maps\.apple\.com|apple\.com\/maps|g\.co\/)[^\s]*/i.test(trimmed) ||
        lower === "done" || lower === "finish" || lower === "ඉවරයි" || lower === "முடிந்தது" ||
        trimmed.length >= 2
      ) return true;
    } else if (step === "CAB_VEHICLE") {
      const vKey = normalizeVehicleKey(trimmed, data.booking_type, pricingSettings);
      if (vKey) return true;
    } else if (step === "CAB_MODEL") {
      const vKey = data.vehicle_key || "car";
      const models = pricingSettings[vKey]?.models || [];
      if (models.some((m) => lower.includes(m.name.toLowerCase()))) return true;
    } else if (step === "CAB_SCHEDULE_DATE") {
      if (extractNaturalDate(trimmed).isRecognized) return true;
    } else if (step === "CAB_SCHEDULE_TIME") {
      if (extractNaturalTime(trimmed).isRecognized) return true;
    } else if (step === "CAB_DISTRICT_VILLAGE" || step === "CAB_PICKUP" || step === "CAB_DROPOFF") {
      if (
        lower === "1" || lower.startsWith("1.") || lower.includes("දන්නවා") || lower.includes("direct link") || lower.includes("i know") ||
        lower === "2" || lower.startsWith("2.") || lower.includes("දන්නේ නෑ") || lower.includes("help") || lower.includes("guide") ||
        /https?:\/\/(?:maps\.google\.com|goo\.gl\/maps|maps\.app\.goo\.gl|www\.google\.com\/maps|google\.com\/maps|maps\.apple\.com|apple\.com\/maps|g\.co\/)[^\s]*/i.test(trimmed)
      ) {
        return true;
      }
      if (trimmed.length >= 2) return true;
    } else if (step === "CAB_TRIP_TYPE") {
      if (lower.includes("one-way") || lower.includes("one way") || lower.includes("round") || lower.includes("up & down") || lower.includes("single") || lower.includes("යාමට")) return true;
    } else if (step === "CAB_PRICE_INTEREST") {
      if (
        isAffirmativeInput(trimmed) || isNegativeInput(trimmed) ||
        lower.includes("ඔව්") || lower.includes("වෙන්කරවා") || lower.includes("නැහැ") || lower.includes("මිල") ||
        lower.includes("book") || lower.includes("checking")
      ) return true;
    } else if (step === "CAB_CONFIRM") {
      if (
        isAffirmativeInput(trimmed) ||
        isNegativeInput(trimmed) ||
        lower.includes("one-way") ||
        lower.includes("one way") ||
        lower.includes("round") ||
        lower.includes("up & down") ||
        lower.includes("පැත්ත")
      ) {
        return true;
      }
    } else if (step === "CAB_PHONE") {
      const digits = trimmed.replace(/\D/g, "");
      if (digits.length >= 7) return true;
    }
  } else if (flow === "DRIVER_HIRE_FLOW") {
    if (step === "DRIVER_VEHICLE_TYPE") {
      if (/^\s*\d+/.test(trimmed) || lower.includes("car") || lower.includes("van") || lower.includes("bike") || lower.includes("lorry") || lower.includes("rider")) return true;
    } else if (step === "DRIVER_NAME") {
      if (trimmed.length >= 2) return true;
    } else if (step === "DRIVER_PHONE") {
      const digits = trimmed.replace(/\D/g, "");
      if (digits.length >= 7) return true;
    } else if (step === "DRIVER_DATE_DURATION") {
      if (trimmed.length >= 2) return true;
    } else if (step === "DRIVER_PICKUP" || step === "DRIVER_ROUTE") {
      if (trimmed.length >= 2) return true;
    } else if (step === "DRIVER_DROPOFF") {
      if (trimmed.length >= 2) return true;
    } else if (step === "DRIVER_CONFIRM") {
      if (isAffirmativeInput(trimmed) || isNegativeInput(trimmed)) return true;
    }
  } else if (flow === "CANCEL_FLOW") {
    if (step === "CANCEL_CONFIRM") {
      if (
        isAffirmativeInput(trimmed) ||
        isNegativeInput(trimmed) ||
        lower.includes("cancel") ||
        lower.includes("keep") ||
        lower.includes("අවලංගු") ||
        lower.includes("එපා") ||
        lower.includes("අත්හැර")
      ) {
        return true;
      }
    }
  } else if (flow === "RENT_A_CAR_FLOW") {
    if (step === "RENT_VEHICLE_CHOICE") {
      const cat = detectRentVehicleCategory(trimmed);
      if (cat) return true;
    } else if (step === "RENT_CONFIRM") {
      if (isAffirmativeInput(trimmed) || isNegativeInput(trimmed)) return true;
    } else if (step === "RENT_PHONE") {
      const digits = trimmed.replace(/\D/g, "");
      if (digits.length >= 7) return true;
    }
  } else if (flow === "DELIVERY_FLOW") {
    if (step === "DELIVERY_DISTRICT_VILLAGE") {
      if (trimmed.length >= 2) return true;
    } else if (step === "DELIVERY_CATEGORY") {
      const cat = detectDeliveryCategory(trimmed);
      if (cat) return true;
    } else if (step === "DELIVERY_VEHICLE") {
      const v = detectDeliveryVehicle(trimmed);
      if (v) return true;
    } else if (step === "DELIVERY_CONFIRM") {
      if (isAffirmativeInput(trimmed) || isNegativeInput(trimmed)) return true;
    } else if (step === "DELIVERY_PHONE") {
      const digits = trimmed.replace(/\D/g, "");
      if (digits.length >= 7) return true;
    }
  }

  return false;
}

function isPossibleQuestion(text: string, messageType?: string): boolean {
  if (messageType === "location") return false;
  const lower = (text || "").toLowerCase().trim();
  if (
    lower.startsWith("location:") ||
    lower.includes("whatsapp location pin") ||
    /^location:\s*[-+]?\d/i.test(lower) ||
    /[-+]?\d{1,2}\.\d+,\s*[-+]?\d{1,3}\.\d+/.test(lower)
  ) {
    return false;
  }

  // Poll options and menu choices starting with digits (e.g. "1. Car", "2. Van", "1)") are NOT questions
  if (/^\s*\d+[\.\)\s-]/.test(lower) || /^\s*\d+\s*$/.test(lower)) {
    return false;
  }

  // Confirmation or reset inputs are NOT questions
  if (isAffirmativeInput(text) || isNegativeInput(text) || isHomeOrResetInput(text)) {
    return false;
  }

  // URLs (Google Maps, Apple Maps, short links with ?ll= / ?q= / ?g_st=ic) are NEVER questions
  if (text.includes("http://") || text.includes("https://")) return false;
  if (lower.includes("?")) return true;

  const engWords = [
    "price", "how much", "rate", "rates", "cost", "charge", "charges", "fare", "estimate", "calculation",
    "km", "kilometer", "distance", "keeyada", "kiyada", "gaana", "gani", "mudal",
    "thiyenawada", "thiyanawada", "thiyeda", "puluwanda", "puluwandha", "puluwan", "baeda", "baedha", "epada",
    "koheda", "kohomada", "mokakda", "monawada", "mokada", "mokatada", "wisthara", "visthara", "detail", "details",
    "danaganna", "danagannada", "thanagannadha", "thanaganna", "dhanaganna", "avashyada", "avashya", "avashava", "oneda", "one", "ona", "onee",
    "karannada", "yannada", "gannada", "ewannada", "kamak nadda", "hariyada", "kawadda", "kavadada", "kavadha", "ai", "ei",
    "mandatory", "required", "need", "needed", "must",
    "ac", "aircon",
    "what", "how", "when", "where", "why", "who", "which", "can you", "do you", "can i", "is it", "possible", "available",
    "wrong", "incorrect", "pila", "waradi", "dura", "weradi",
    "mudiyuma", "mudiyatha", "ealuma", "theriyuma", "iruka", "irukka", "irukkuma", "vilai", "katnam", "ethana", "evvalavu", "evvalo", "yevvalavu", "thavarana", "maathu",
    "help", "doubt", "santhegam", "kelvi", "inquiry", "support", "faq", "advance", "payment", "luggage", "deposit", "discount",
    "seating", "seats", "passenger", "passengers", "safe", "hours",
    "epadi", "eppadi", "enna", "enga", "eppo", "varuma", "tharuveengala", "wahanayak", "enaku", "sollu", "solla", "theriyum", "theriyala", "neram", "ethana mani", "eppo varum", "varuvingala", "varuveengala", "vanthuduma",
    "panam", "kaasu", "munpanam", "kattanuma", "petrol", "diesel", "toll", "highway", "expressway",
    "driver", "vanthutara", "call pannuvaara", "call seivaara", "solla mudiyuma", "sollunga", "driver number", "driver call"
  ];

  const sinWords = [
    "මිල", "කීයද", "ගාණ", "කොහෙද", "තියෙනවද", "පුළුවන්ද", "විස්තර", "වැරදි", "දුර", "අවලංගු", "ප්‍රශ්න", "සහාය",
    "මොකක්ද", "මොනවාද", "කොහොමද", "කවද්ද", "කීයටද", "ඒසී", "ගාස්තු", "ගාස්තුව", "කොමිස්",
    "දැනගන්න", "දැනගන්නද", "අවශ්‍ය", "අවශ්‍යද", "ඕනෙද", "ඕන", "ඕනේද", "ඇයි", "මොකටද", "බැරිද", "එපාද"
  ];

  if (text.length > 80 && !lower.startsWith("location:")) return true;

  for (const w of engWords) {
    const regex = new RegExp(`\\b${w.replace(/\//g, "\\/")}\\b`, "i");
    if (regex.test(lower)) return true;
  }

  for (const w of sinWords) {
    if (lower.includes(w)) return true;
  }

  return false;
}

// ============================================================================
// SIMPLE LEAD MODE (No Polls, Welcome + 10-Point Sinhala Form + FAQ AI + Admin Alert)
// Keeps all legacy poll/flow functions intact below so they can be re-enabled anytime.
// ============================================================================
export const SIMPLE_LEAD_MODE = true;
const SIMPLE_LEAD_COOLDOWN_MS = 24 * 60 * 60 * 1000; // 24 hours

export const BASIC_TRIP_DETAILS_FORM = `අප වෙත පහත ඉල්ලා ඇති මූලික තොරතුරු අදාළ අංක යොදා ලබාදෙන්න. ඉතා ඉක්මනින් ගමනට අදාළ නිවැරදිම Final Quotation එක එවන්නම්.

1- ආරම්භක ස්ථානය -

2- ගමන යන ස්ථානය -

3- අවසන් කරන ස්ථානය -

4- කී දෙනෙක් ගමන යනවාද -

5- දින කීයක ගමනක්ද -

6- යාමට ඒමට දෙකටමද -

7- අවශ්‍ය වාහනය -

8- AC / Non AC -

9- A-High roof / B-Flat roof / C-Any Van / D-Any Car

10- ස්ථාන කිහිපයකට යන්නේ නම් එම ස්ථාන පිළිවෙළින් පහත දක්වන්න.
1 -
2 -
3 -
4 -
5 -

ටයිප් කිරීම අපහසුනම් පිළිවෙළින් අංකය කියා අංකයට අදාළ පිළිතුර කියන්න. එලෙස සියල්ලම එක වොයිස් මැසේජ් එකකින් යොමුකරන්න. ස්තූතියි.`;

function getWelcomeMessage(welcomeSetting?: any): string {
  if (welcomeSetting?.text?.trim()) {
    return welcomeSetting.text.trim();
  }
  return "Welcome to Central Cabs & Delivery / Central Cabs වෙත සාදරයෙන් පිළිගනිමු!";
}

const MAX_KNOWLEDGE_BASE_CHARS = 14000;

async function fetchKnowledgeBaseText(
  supabase: any,
  userId: string,
  userMessage: string
): Promise<string> {
  try {
    const { data: topics, error } = await supabase
      .schema("central_cab")
      .from("ai_knowledge_topics")
      .select("topic, category, content, priority, updated_at")
      .eq("user_id", userId)
      .eq("is_active", true)
      .order("priority", { ascending: false })
      .order("updated_at", { ascending: false });

    if (error || !Array.isArray(topics) || topics.length === 0) {
      return "";
    }

    const tokens = (userMessage || "")
      .toLowerCase()
      .replace(/[?!,.:;()_\-/\\]+/g, " ")
      .split(/\s+/)
      .filter((w) => w.length >= 2);

    const scored = topics
      .filter((t: any) => String(t?.topic || "").trim() && String(t?.content || "").trim())
      .map((t: any, idx: number) => {
        const topicLower = String(t.topic).toLowerCase();
        const contentLower = String(t.content).toLowerCase();
        let score = (Number(t.priority) || 0) * 2;
        for (const tok of tokens) {
          if (topicLower.includes(tok)) score += 5;
          else if (contentLower.includes(tok)) score += 1;
        }
        return { t, score, idx };
      })
      .sort((a, b) => (b.score !== a.score ? b.score - a.score : a.idx - b.idx));

    const blocks: string[] = [];
    let totalLen = 0;
    for (const { t } of scored) {
      const cat = String(t.category || "general").trim();
      const header = `### Topic: ${String(t.topic).trim()} [${cat}]\n`;
      const body = String(t.content).trim();
      const block = `${header}${body}`;
      if (totalLen + block.length > MAX_KNOWLEDGE_BASE_CHARS) {
        const remaining = MAX_KNOWLEDGE_BASE_CHARS - totalLen - header.length - 4;
        if (remaining > 120) {
          blocks.push(`${header}${body.slice(0, remaining)}...`);
        }
        break;
      }
      blocks.push(block);
      totalLen += block.length + 2;
    }

    return blocks.join("\n\n");
  } catch (err) {
    console.warn("[fetchKnowledgeBaseText] Warning:", err);
    return "";
  }
}

async function classifyLeadOrFaqWithAi(
  supabase: any,
  userId: string,
  userMessage: string,
  phoneNumber: string
): Promise<{ type: "faq_question" | "trip_details" | "greeting"; reply: string }> {
  const trimmed = (userMessage || "").trim();
  const lower = trimmed.toLowerCase();

  // Fast deterministic checks to avoid unnecessary AI calls
  if (/^(hi+|hello+|hey+|good\s*(morning|afternoon|evening)|ayubowan|ආයුබෝවන්|ok|okay|thanks?|thank\s*you|ස්තූතියි|හරි|ඔව්)\.?$/i.test(lower)) {
    return { type: "greeting", reply: "" };
  }

  // Filled numbered form (e.g. "1- Colombo", "2. Kandy")
  const numberedMatches = trimmed.match(/(?:^|\n)\s*(?:10|[1-9])\s*[-–.)]\s*\S+/g) || [];
  if (numberedMatches.length >= 2) {
    return { type: "trip_details", reply: "" };
  }

  // Fetch active FAQs and topic-based AI Training knowledge in parallel
  let faqs: Array<{ question: string; answer: string }> = [];
  let knowledgeText = "";
  try {
    const [faqRes, kbText] = await Promise.all([
      supabase
        .schema("central_cab")
        .from("faqs")
        .select("question, answer")
        .eq("is_active", true)
        .eq("user_id", userId),
      fetchKnowledgeBaseText(supabase, userId, trimmed),
    ]);
    if (Array.isArray(faqRes?.data)) faqs = faqRes.data;
    knowledgeText = kbText;
  } catch (err) {
    console.warn("[classifyLeadOrFaqWithAi] Knowledge fetch warning:", err);
  }

  const faqText = faqs.length > 0
    ? faqs.map((f) => `Q: ${f.question}\nA: ${f.answer}`).join("\n\n")
    : "No custom FAQs available in database.";

  const knowledgeSection = knowledgeText
    ? `\n=== AI TRAINING KNOWLEDGE BASE (TOPICS & NOTES) ===\n${knowledgeText}\n`
    : "";

  const openRouterApiKey = Deno.env.get("OPENROUTER_API_KEY_CENTRAL_CAB") || Deno.env.get("OPENROUTER_API_KEY");
  const openRouterModel = Deno.env.get("OPENROUTER_MODEL_CENTRAL_CAB") || "google/gemini-3.1-flash-lite";

  if (!openRouterApiKey) {
    // Offline fallback only if OpenRouter API key is not configured
    for (const f of faqs) {
      const qLower = (f.question || "").toLowerCase().trim();
      if (qLower && (qLower.includes(lower) || lower.includes(qLower)) && lower.length >= 8) {
        return { type: "faq_question", reply: f.answer };
      }
    }
    return isPossibleQuestion(trimmed)
      ? {
          type: "faq_question",
          reply: "අපගේ නියෝජිතයෙකු ඉක්මනින් ඔබට පිළිතුරු ලබා දෙනු ඇත.",
        }
      : { type: "trip_details", reply: "" };
  }

  // Detect reply language from script/message
  const hasSinhala = /[\u0D80-\u0DFF]/.test(trimmed);
  const looksEnglish = /^[a-z0-9\s.,?!'":;()\-/]+$/i.test(trimmed) && !/\b(oyala|oyata|thiyeda|thiyenawada|puluwanda|kiyada|ganna|yanna|kohomada|danna|ewanna|kawadda|nadda|mokakda|eka|eke)\b/i.test(lower);
  const langRule = looksEnglish && !hasSinhala
    ? "Reply in polite, concise English."
    : "Reply in polite, natural Sinhala script (even if the user wrote in Singlish).";

  const systemPrompt = `You are the Ceylon Central Cabs & Delivery WhatsApp Assistant.
We have ALREADY sent the customer a 10-point trip details form and are waiting for them to fill it or ask a question.
${knowledgeSection}
=== VERIFIED DATABASE FAQS ===
${faqText}

=== STRICT RULES ===
- Classify the customer's message into ONE of:
  1. "faq_question": The customer is asking a question/doubt about our services, vehicles, policies, booking process, cancellation, airport transfers, lorry/van/bus availability, pricing policy, or any topic covered above.
     - Answer accurately based ONLY on the AI TRAINING KNOWLEDGE BASE (TOPICS & NOTES) and VERIFIED DATABASE FAQS above in 1-3 concise sentences. Combine relevant points naturally if needed.
     - Do NOT invent exact trip prices, per-km rates, or discounts that are NOT explicitly written above. If asked for exact price and not explicitly listed above, politely ask them to share their trip details from the form above so our team can send the Final Quotation.
     - If the question is NOT covered in either the AI Training Topics or the FAQs, reply briefly that our team will answer shortly with the exact details.
     - ${langRule}
  2. "trip_details": The customer is sharing trip/booking details (pickup, destination, dates, passenger count, vehicle preference, AC/Non-AC, route, stops, or their name/number for a hire). Set "reply" to "".
  3. "greeting": Simple greeting, acknowledgment, or emoji with no question and no trip details. Set "reply" to "".

Output STRICTLY raw JSON (no markdown, no backticks):
{
  "type": "faq_question" | "trip_details" | "greeting",
  "reply": "string"
}`;

  try {
    const res = await fetch("https://openrouter.ai/api/v1/chat/completions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${openRouterApiKey}`,
        "Content-Type": "application/json",
        "HTTP-Referer": "https://centralcabs.buildstart.io",
        "X-Title": "Central Cabs Lead & FAQ Bot",
      },
      body: JSON.stringify({
        model: openRouterModel,
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: trimmed },
        ],
        temperature: 0.3,
        max_tokens: 400,
      }),
      signal: AbortSignal.timeout(10000),
    });

    if (res.ok) {
      const json = await res.json();
      let cleaned = (json?.choices?.[0]?.message?.content || "").trim();
      if (cleaned.startsWith("```")) {
        cleaned = cleaned.replace(/^```[a-z]*\n?/i, "").replace(/\n?```$/i, "").trim();
      }
      const parsed = JSON.parse(cleaned);
      if (parsed && ["faq_question", "trip_details", "greeting"].includes(parsed.type)) {
        return {
          type: parsed.type,
          reply: typeof parsed.reply === "string" ? parsed.reply.trim() : "",
        };
      }
    } else {
      console.warn("[classifyLeadOrFaqWithAi] OpenRouter HTTP error:", res.status, await res.text());
    }
  } catch (err) {
    console.warn("[classifyLeadOrFaqWithAi] AI error:", err);
  }

  // Safe fallback if AI request fails
  if (isPossibleQuestion(trimmed)) {
    return {
      type: "faq_question",
      reply: "අපගේ නියෝජිතයෙකු ඉක්මනින් ඔබට පිළිතුරු ලබා දෙනු ඇත.",
    };
  }
  return { type: "trip_details", reply: "" };
}

function isBareLocationOrMapLink(text: string, messageType?: string): boolean {
  if (messageType === "location") return true;
  const trimmed = (text || "").trim();
  if (!trimmed) return false;
  if (/^https?:\/\/(?:maps\.google\.com|goo\.gl\/maps|maps\.app\.goo\.gl|www\.google\.com\/maps|google\.com\/maps|maps\.apple\.com|apple\.com\/maps|g\.co\/)\S*$/i.test(trimmed)) {
    return true;
  }
  if (/^location:\s*[-+]?\d{1,2}\.\d+,\s*[-+]?\d{1,3}\.\d+/i.test(trimmed)) {
    return true;
  }
  return false;
}

async function hasRecentActiveOrder(
  supabase: any,
  userId: string,
  phoneNumber: string
): Promise<boolean> {
  try {
    const phoneDigits = String(phoneNumber || "").split("@")[0].replace(/\D/g, "");
    const last9 = phoneDigits.slice(-9);
    if (!phoneDigits) return false;

    const cutoffIso = new Date(Date.now() - 48 * 60 * 60 * 1000).toISOString();
    const { data: recentOrders } = await supabase
      .schema("central_cab")
      .from("orders")
      .select("id, status, customer_phone, whatsapp_phone, custom_fields")
      .eq("user_id", userId)
      .in("status", ["pending", "confirmed", "assigned"])
      .gte("updated_at", cutoffIso)
      .order("updated_at", { ascending: false })
      .limit(20);

    return (recentOrders || []).some((ord: any) => {
      const cf = ord?.custom_fields || {};
      const phones: string[] = [
        ord?.customer_phone,
        ord?.whatsapp_phone,
        ...(Array.isArray(cf.customer_sent_phones) ? cf.customer_sent_phones : []),
      ].map((p: any) => String(p || "").replace(/\D/g, ""));
      return phones.some((d) => d && (d === phoneDigits || (last9.length >= 7 && d.endsWith(last9))));
    });
  } catch (err) {
    console.warn("[hasRecentActiveOrder] Warning:", err);
    return false;
  }
}

export async function processCustomerChatStep(
  supabase: any,
  supabaseUrl: string,
  supabaseServiceKey: string,
  userId: string,
  phoneNumber: string,
  messageText: string,
  messageType: string,
  rawPayload: any,
  session: BotSessionState,
  pricingSettings: PricingSettings,
  systemSettings: CabSystemSettings,
  sessionApiKey: string,
  welcomeSetting?: any
): Promise<StepProcessResult> {
  const trimmed = (messageText || "").trim();
  const lower = trimmed.toLowerCase();
  const data = session.session_data || {};

  // =========================================================================
  // 0. SIMPLE LEAD MODE (No Polls: Welcome + 10-Point Form + FAQ AI + Admin Alert)
  // =========================================================================
  if (SIMPLE_LEAD_MODE) {
    const sentAtMs = data.welcome_sent_at ? new Date(data.welcome_sent_at).getTime() : 0;
    const isWithinCooldown =
      session.current_step === "AWAITING_DETAILS" &&
      sentAtMs > 0 &&
      (Date.now() - sentAtMs) < SIMPLE_LEAD_COOLDOWN_MS;

    // Guard for customers who already have an active/confirmed/assigned order (last 48h):
    // Prevent re-sending Welcome + 10-point form or firing false "New Trip Lead" alerts on pickup map links / short acks.
    const activeOrderExists = await hasRecentActiveOrder(supabase, userId, phoneNumber);
    if (activeOrderExists) {
      if (isBareLocationOrMapLink(trimmed, messageType)) {
        console.log(`[stateMachine] SIMPLE_LEAD_MODE: Active order exists for ${phoneNumber}; ignoring bare map/location pin (no false New Trip Lead).`);
        return {
          replyText: "",
          nextFlow: "IDLE",
          nextStep: "BOOKING_COMPLETED",
          sessionData: data,
        };
      }

      if (!isWithinCooldown) {
        // Still answer direct FAQ questions cleanly, but never re-send Welcome + 10-point form on an active order
        if (trimmed && isPossibleQuestion(trimmed, messageType)) {
          const classified = await classifyLeadOrFaqWithAi(supabase, userId, trimmed, phoneNumber);
          if (classified.type === "faq_question" && classified.reply) {
            return {
              replyText: classified.reply,
              nextFlow: "IDLE",
              nextStep: "BOOKING_COMPLETED",
              sessionData: data,
            };
          }
        }
        console.log(`[stateMachine] SIMPLE_LEAD_MODE: Active order exists for ${phoneNumber}; suppressing duplicate Welcome + 10-point form.`);
        return {
          replyText: "",
          nextFlow: "IDLE",
          nextStep: "BOOKING_COMPLETED",
          sessionData: data,
        };
      }
    }

    // First message (or after 24-hour cooldown): send Welcome banner/text + 10-point Sinhala form
    if (!isWithinCooldown) {
      const welcomeMsg = getWelcomeMessage(welcomeSetting);
      const welcomeMedia =
        welcomeSetting?.media_url ||
        (Array.isArray(welcomeSetting?.media_urls) && welcomeSetting.media_urls[0]) ||
        undefined;
      console.log(`[stateMachine] SIMPLE_LEAD_MODE: Sending Welcome + 10-point form to ${phoneNumber}`);
      return {
        replyText: welcomeMsg,
        mediaUrl: welcomeMedia,
        followUpMessages: [BASIC_TRIP_DETAILS_FORM],
        nextFlow: "IDLE",
        nextStep: "AWAITING_DETAILS",
        sessionData: {
          ...data,
          language: "si",
          welcome_sent_at: new Date().toISOString(),
        },
      };
    }

    // Subsequent message within 24h: handle voice notes, trip details, or FAQ questions (NO Polls!)
    const cleanPhone = String(phoneNumber || "").split("@")[0].replace(/\D/g, "");
    const customerName =
      rawPayload?.payload?._data?.notifyName ||
      rawPayload?.notifyName ||
      rawPayload?._data?.notifyName ||
      "";
    const customerLabel = customerName ? `${customerName} (+${cleanPhone})` : `+${cleanPhone}`;

    // Voice note lead
    if (messageType === "ptt" || messageType === "audio") {
      console.log(`[stateMachine] SIMPLE_LEAD_MODE: Voice lead received from ${phoneNumber}`);
      return {
        replyText: "ස්තූතියි! ඔබගේ Voice පණිවිඩය අපට ලැබුණා. අපගේ කණ්ඩායම එය පරීක්ෂා කර ඉතා ඉක්මනින් Final Quotation එක WhatsApp මගින් එවනු ඇත. 🙏",
        adminAlertText: `🔔 *New Voice Lead — Central Cabs*\n━━━━━━━━━━━━━━━━━━━━\n👤 *Customer:* ${customerLabel}\n🎤 *Details:* Customer sent a voice message.\nPlease listen in WhatsApp chat & send Final Quotation.`,
        leadUpdate: { message: "[Voice Message Lead]", isVoice: true },
        nextFlow: "IDLE",
        nextStep: "AWAITING_DETAILS",
        sessionData: data,
      };
    }

    if (!trimmed) {
      return {
        replyText: "",
        nextFlow: "IDLE",
        nextStep: "AWAITING_DETAILS",
        sessionData: data,
      };
    }

    // Classify message: FAQ question vs Trip details vs Simple greeting
    const classified = await classifyLeadOrFaqWithAi(supabase, userId, trimmed, phoneNumber);
    console.log(`[stateMachine] SIMPLE_LEAD_MODE: Classified '${trimmed.substring(0, 40)}' as ${classified.type}`);

    if (classified.type === "faq_question" && classified.reply) {
      return {
        replyText: classified.reply,
        nextFlow: "IDLE",
        nextStep: "AWAITING_DETAILS",
        sessionData: data,
      };
    }

    if (classified.type === "trip_details") {
      return {
        replyText: "ස්තූතියි! ඔබගේ ගමන් විස්තර අපට ලැබුණා. අපගේ කණ්ඩායම පරීක්ෂා කර ඉතා ඉක්මනින් Final Quotation එක WhatsApp මගින් එවනු ඇත. 🙏",
        adminAlertText: `🔔 *New Trip Lead — Central Cabs*\n━━━━━━━━━━━━━━━━━━━━\n👤 *Customer:* ${customerLabel}\n\n📝 *Details:*\n${trimmed}\n━━━━━━━━━━━━━━━━━━━━`,
        leadUpdate: { message: trimmed, isVoice: false },
        nextFlow: "IDLE",
        nextStep: "AWAITING_DETAILS",
        sessionData: data,
      };
    }

    // Simple greeting / ack inside 24h cooldown -> stay quiet (no spam, no polls)
    return {
      replyText: "",
      nextFlow: "IDLE",
      nextStep: "AWAITING_DETAILS",
      sessionData: data,
    };
  }

  // Session Expiration Guard: If an in-progress session has been idle for > 3 hours, reset to WELCOME
  const lastActive = session.last_interaction || session.updated_at;
  if (lastActive) {
    const lastActiveTime = new Date(lastActive).getTime();
    const THREE_HOURS_MS = 3 * 60 * 60 * 1000;
    const isStale = (Date.now() - lastActiveTime) > THREE_HOURS_MS;
    const isCompletedOrIdle = session.flow_type === "IDLE" && (session.current_step === "WELCOME" || session.current_step === "BOOKING_COMPLETED");
    if (isStale && !isCompletedOrIdle) {
      console.log(`[stateMachine] Stale session detected for ${phoneNumber} (inactive for ${Math.round((Date.now() - lastActiveTime) / 60000)} mins). Resetting to WELCOME.`);
      session.flow_type = "IDLE";
      session.current_step = "WELCOME";
      data.language = data.language || "si";
      Object.keys(data).forEach((k) => {
        if (k !== "language") delete data[k];
      });
      session.session_data = data;
    }
  }

  // Retrieve session language or allow explicit keyword switches (sinhala, english)
  if (lower === "sinhala" || lower === "සිංහල" || lower === "singlish") {
    data.language = "si";
  } else if (lower === "english" || lower === "en") {
    data.language = "en";
  }
  let lang: SupportedLanguage = data.language === "en" ? "en" : "si";

  // =========================================================================
  // 1. GLOBAL RESET INTERCEPTION (Poll vote or text command)
  // =========================================================================
  if (isResetChoice(trimmed) || isHomeOrResetInput(trimmed, session.current_step)) {
    if (session.current_step === "CAB_MULTI_DEST_INFO") {
      return {
        replyText: getStepPromptText("IDLE", "CATEGORY_CHOICE", lang),
        poll: getCategoryPoll(lang),
        sendTextWithPoll: true,
        nextFlow: "IDLE",
        nextStep: "CATEGORY_CHOICE",
        sessionData: { language: lang },
      };
    }
    console.log(`[stateMachine] Reset/Menu requested by ${phoneNumber}`);
    return {
      replyText: "Please choose your preferred language / කරුණාකර ඔබගේ භාෂාව තෝරන්න:",
      poll: getLanguagePoll(),
      sendTextWithPoll: true,
      nextFlow: "IDLE",
      nextStep: "LANGUAGE_CHOICE",
      sessionData: {},
    };
  }

  // =========================================================================
  // GLOBAL CHANGE LANGUAGE INTERCEPTION
  // =========================================================================
  const isChangeLangCmd =
    lower === "language" ||
    lower === "change language" ||
    lower === "භාෂාව" ||
    lower === "lang";
  if (isChangeLangCmd) {
    console.log(`[stateMachine] Language change requested by ${phoneNumber}`);
    return {
      replyText: "Please choose your preferred language / කරුණාකර ඔබගේ භාෂාව තෝරන්න:",
      poll: getLanguagePoll(),
      sendTextWithPoll: true,
      nextFlow: "IDLE",
      nextStep: "LANGUAGE_CHOICE",
      sessionData: data,
    };
  }

  // =========================================================================
  // 2. GLOBAL CANCEL ORDER INTERCEPTION
  // =========================================================================
  const isDirectCancelCommand = isCancelCommand(trimmed);
  const isConfirmationStep =
    (session.current_step || "WELCOME") === "CANCEL_CONFIRM" ||
    (session.current_step || "WELCOME") === "CAB_CONFIRM" ||
    (session.current_step || "WELCOME") === "DELIVERY_CONFIRM" ||
    (session.current_step || "WELCOME") === "RENT_CONFIRM";

  if (isDirectCancelCommand && !isConfirmationStep) {
    return await startCancelFlow(supabase, userId, phoneNumber, session.current_step, lang, welcomeSetting);
  }

  // =========================================================================
  // GLOBAL HELP / FAQ INTERCEPTION
  // =========================================================================
  const isHelpCmd = isHelpChoice(trimmed);
  if (isHelpCmd && !isConfirmationStep && (session.current_step || "WELCOME") !== "CAB_DROPOFF") {
    const isPausedFromBooking = (session.flow_type === "CAB_FLOW" || session.flow_type === "DELIVERY_FLOW" || session.flow_type === "RENT_A_CAR_FLOW" || session.flow_type === "DRIVER_HIRE_FLOW");
    if (isPausedFromBooking) {
      data.paused_flow = session.flow_type;
      data.paused_step = session.current_step;
    }
    const helpPrompt = lang === "en"
      ? (isPausedFromBooking
        ? "❓ *How can we help you?*\n\nPlease type your question or doubt here. Once answered, you can continue your booking right from where you left off.\n\n(Type *Continue* to resume booking, or *Menu* to return to main menu)"
        : "❓ *How can we help you?*\n\nPlease type your question or inquiry here. We will answer you right away based on our FAQs.\n\n(Type *Menu* anytime to return to main options)")
      : (isPausedFromBooking
        ? "❓ *ඔබට දැනගැනීමට අවශ්‍ය කුමක්ද?*\n\nඔබගේ ප්‍රශ්නය මෙහි Type කරන්න. පිළිතුර ලබා දුන් පසු ඔබ නැවතුණු තැනින්ම Booking එක ඉදිරියට ගෙන යා හැක.\n\n(Booking එක ඉදිරියට ගෙන යාමට *Continue* හෝ මෙනුවට යාමට *Menu* Type කරන්න)"
        : "❓ *ඔබට දැනගැනීමට අවශ්‍ය කුමක්ද?*\n\nඔබගේ ප්‍රශ්නය මෙහි Type කරන්න. අපගේ FAQ සහ සේවා විස්තර අනුව ඔබට වහාම පිළිතුරු ලබා දෙනු ඇත.\n\n(ප්‍රධාන මෙනුවට යාමට *Menu* Type කරන්න)");

    return {
      replyText: helpPrompt,
      nextFlow: "FAQ_FLOW",
      nextStep: "FAQ_ASK",
      sessionData: data,
    };
  }

  // =========================================================================
  // 3. WELCOME & RESTART COMMANDS
  // =========================================================================
  const isRestartGreeting = lower === "hi" || lower === "hello" || lower === "hey" || lower === "start";
  if (isRestartGreeting) {
    console.log(`[stateMachine] Restart/Greeting received from ${phoneNumber}`);
    const welcomeMsg = getWelcomeMessage(welcomeSetting);
    const welcomeMedia = welcomeSetting?.media_url || (Array.isArray(welcomeSetting?.media_urls) && welcomeSetting.media_urls[0]) || undefined;
    return {
      replyText: welcomeMsg,
      poll: getLanguagePoll(),
      mediaUrl: welcomeMedia,
      sendTextWithPoll: true,
      nextFlow: "IDLE",
      nextStep: "LANGUAGE_CHOICE",
      sessionData: data,
    };
  }

  const flow = session.flow_type || "IDLE";
  const step = session.current_step || "WELCOME";

  // 0. Global Menu / Reset handler - Immediately returns to Language Choice
  if (isHomeOrResetInput(trimmed, step)) {
    if (step === "CAB_MULTI_DEST_INFO") {
      return {
        replyText: getStepPromptText("IDLE", "CATEGORY_CHOICE", lang),
        poll: getCategoryPoll(lang),
        sendTextWithPoll: true,
        nextFlow: "IDLE",
        nextStep: "CATEGORY_CHOICE",
        sessionData: { language: lang },
      };
    }
    console.log(`[stateMachine] Reset/Menu requested by ${phoneNumber} from ${flow}/${step}`);
    return {
      replyText: "Please choose your preferred language / කරුණාකර ඔබගේ භාෂාව තෝරන්න:",
      poll: getLanguagePoll(),
      sendTextWithPoll: true,
      nextFlow: "IDLE",
      nextStep: "LANGUAGE_CHOICE",
      sessionData: {},
    };
  }

  // Invalid fallback helper
  const invalidFallback = async (fallbackStr: string, stepPoll?: PollPayload): Promise<StepProcessResult> => {
    const aiReply = await handleAiFallback(
      supabase,
      userId,
      trimmed,
      fallbackStr,
      pricingSettings,
      lang,
      session,
      phoneNumber
    );

    if (aiReply.includes("INTENT_CANCEL_ORDER")) {
      return await startCancelFlow(supabase, userId, phoneNumber, step, lang, welcomeSetting);
    }
    if (aiReply.includes("INTENT_WRONG_LOCATION")) {
      delete data.pickup_text;
      delete data.pickup_coords;
      delete data.dropoff_text;
      delete data.dropoff_coords;
      const nextStep = flow === "DELIVERY_FLOW" ? "DELIVERY_PICKUP" : "CAB_PICKUP";
      return {
        replyText: lang === "en"
          ? "We noticed your location or distance seems incorrect. Please enter your pickup location again:"
          : "ඔබගේ Location එක හෝ දුර ප්‍රමාණය වැරදි බව අපි හඳුනා ගත්තෙමු. කරුණාකර නැවත ඔබගේ Pickup Location එක ලබා දෙන්න:",
        nextFlow: flow,
        nextStep,
        sessionData: data,
      };
    }

    if (aiReply.includes("NOT_A_QUESTION")) {
      return {
        replyText: fallbackStr,
        poll: stepPoll,
        sendTextWithPoll: !!stepPoll,
        nextFlow: flow,
        nextStep: step,
        sessionData: data,
      };
    }

    // AI answered the question or returned unknown info: format clean resumption
    let finalAnswer = aiReply.split("\n\nSYSTEM PROMPT TO APPEND:")[0].trim();
    if (finalAnswer.includes("UNKNOWN_INFO") || finalAnswer.includes("Sorry, I don't have that information")) {
      finalAnswer = lang === "en"
        ? "💡 We do not currently have specific information for this query in our FAQs. Our customer agent will assist you shortly with the details."
        : "💡 අපගේ FAQ විස්තර වල ඔබගේ ප්‍රශ්නයට අදාළ තොරතුරු දැනට ඇතුළත් කර නොමැත. අපගේ නියෝජිතයෙකු හෝ රියදුරු මහතා ඔබව සම්බන්ධ කරගෙන අවශ්‍ය විස්තර ලබා දෙනු ඇත.";
    }

    const resumeHeader = lang === "en"
      ? "━━━━━━━━━━━━━━━━━━━━\n📌 *Please continue your booking:*\n"
      : "━━━━━━━━━━━━━━━━━━━━\n📌 *ඔබගේ Booking එක ඉදිරියට ගෙන යමු:*\n";

    const effectivePoll = stepPoll || getStepPollForCurrentStep(flow, step, data, lang, pricingSettings);

    return {
      replyText: `${finalAnswer}\n\n${resumeHeader}${fallbackStr}`,
      poll: effectivePoll,
      sendTextWithPoll: !!effectivePoll,
      nextFlow: flow,
      nextStep: step,
      sessionData: data,
    };
  };

  // Check if current message is a location pin/address or currently on a location input step
  const isLocationMsg = messageType === "location"
    || lower.startsWith("location:")
    || lower.includes("whatsapp location pin")
    || Boolean(rawPayload?.locationDetails)
    || /https?:\/\/(?:maps\.google\.com|goo\.gl\/maps|maps\.app\.goo\.gl|www\.google\.com\/maps|google\.com\/maps|maps\.apple\.com|apple\.com\/maps|g\.co\/)[^\s]*/i.test(trimmed)
    || /[-+]?\d{1,2}\.\d+,\s*[-+]?\d{1,3}\.\d+/.test(trimmed);

  const isQuestion = isPossibleQuestion(trimmed, messageType);
  const isExpectedAnswer = isExpectedStepAnswer(flow, step, trimmed, data, pricingSettings);
  const shouldEvaluateWithAi = !isLocationMsg && (isQuestion || !isExpectedAnswer);

  // AI-first tool calling decision for active booking flows
  if ((flow === "CAB_FLOW" || flow === "DELIVERY_FLOW" || flow === "RENT_A_CAR_FLOW" || flow === "DRIVER_HIRE_FLOW") && shouldEvaluateWithAi) {
    const aiResult = await classifyAndAnswerWithAi(
      supabase,
      userId,
      trimmed,
      pricingSettings,
      lang,
      session,
      phoneNumber
    );

    if (aiResult.action === "cancel") {
      return await startCancelFlow(supabase, userId, phoneNumber, step, lang, welcomeSetting);
    }
    if (aiResult.action === "main_menu") {
      return {
        replyText: "Please choose your preferred language / කරුණාකර ඔබගේ භාෂාව තෝරන්න:",
        poll: getLanguagePoll(),
        sendTextWithPoll: true,
        nextFlow: "IDLE",
        nextStep: "LANGUAGE_CHOICE",
        sessionData: {},
      };
    }
    if (aiResult.action === "answer_question" && aiResult.reply) {
      if (aiResult.reply.includes("INTENT_WRONG_LOCATION")) {
        delete data.pickup_text;
        delete data.pickup_coords;
        delete data.dropoff_text;
        delete data.dropoff_coords;
        const nextStep = flow === "DELIVERY_FLOW" ? "DELIVERY_PICKUP" : "CAB_PICKUP";
        return {
          replyText: lang === "en"
            ? "We noticed your location or distance seems incorrect. Please enter your pickup location again as shown in the guide above:"
            : "ඔබගේ Location එක හෝ දුර ප්‍රමාණය වැරදි බව අපි හඳුනා ගත්තෙමු. කරුණාකර ඉහත Guide එකේ පරිදි ඔබගේ Pickup Location එක නැවත ලබා දෙන්න:",
          mediaUrl: "https://central-cab-customization.vercel.app/guides/pickup_guide.jpg",
          nextFlow: flow,
          nextStep,
          sessionData: data,
        };
      }

      const stepPrompt = getStepPromptText(flow, step, lang);
      const stepPoll = getStepPollForCurrentStep(flow, step, data, lang, pricingSettings);
      const resumeHeader = lang === "en"
        ? "━━━━━━━━━━━━━━━━━━━━\n📌 *Please continue your booking:*\n"
        : "━━━━━━━━━━━━━━━━━━━━\n📌 *ඔබගේ Booking එක ඉදිරියට ගෙන යමු:*\n";

      return {
        replyText: `${aiResult.reply}\n\n${resumeHeader}${stepPrompt}`,
        poll: stepPoll,
        sendTextWithPoll: !!stepPoll,
        nextFlow: flow,
        nextStep: step,
        sessionData: data,
      };
    }
  }

  // =========================================================================
  // 4. WELCOME & LANGUAGE CHOICE
  // =========================================================================
  if (step === "WELCOME") {
    const welcomeMsg = getWelcomeMessage(welcomeSetting);
    const welcomeMedia = welcomeSetting?.media_url || (Array.isArray(welcomeSetting?.media_urls) && welcomeSetting.media_urls[0]) || undefined;
    return {
      replyText: welcomeMsg,
      poll: getLanguagePoll(),
      mediaUrl: welcomeMedia,
      sendTextWithPoll: true,
      nextFlow: "IDLE",
      nextStep: "LANGUAGE_CHOICE",
      sessionData: data,
    };
  }

  if (step === "LANGUAGE_CHOICE") {
    const chosenLang = detectLanguageSelection(trimmed);
    if (chosenLang) {
      data.language = chosenLang;
      lang = chosenLang;
      console.log(`[stateMachine] Language selected: ${chosenLang} for ${phoneNumber}`);
      const welcomeGreeting = lang === "en"
        ? "Welcome! 😊 Ceylon Central Cabs.\nLet's check the estimated prices for your trip first!"
        : lang === "ta"
        ? "வணக்கம்! 😊 Ceylon Central Cabs-க்கு அன்புடன் வரவேற்கிறோம்.\nமுதலில் உங்கள் பயணத்திற்கான கட்டணங்களைப் பார்ப்போமா?"
        : "ආයුබෝවන්! 😊 Ceylon Central Cabs වෙත ඔබව සාදරයෙන් පිළිගනිමු.\nඅපි මුලින්ම ඔබේ ගමනට මිල ගණන් බලාගෙන ඉමුද?";
      return {
        replyText: welcomeGreeting,
        poll: getCategoryPoll(lang),
        sendTextWithPoll: true,
        nextFlow: "IDLE",
        nextStep: "CATEGORY_CHOICE",
        sessionData: data,
      };
    }

    // Invalid language selection: re-prompt language poll
    return {
      replyText: "Please choose your preferred language / කරුණාකර ඔබගේ භාෂාව තෝරන්න:",
      poll: getLanguagePoll(),
      sendTextWithPoll: true,
      nextFlow: "IDLE",
      nextStep: "LANGUAGE_CHOICE",
      sessionData: data,
    };
  }

  // =========================================================================
  // POST-BOOKING COMPLETED STATE
  // =========================================================================
  if (step === "BOOKING_COMPLETED") {
    if (isHelpChoice(trimmed)) {
      return {
        replyText: lang === "en"
          ? "❓ *How can we help you?*\n\nPlease type your question or inquiry here. We will answer you right away based on our FAQs.\n\n(Type *Menu* anytime to return to main options)"
          : "❓ *ඔබට දැනගැනීමට අවශ්‍ය කුමක්ද?*\n\nඔබගේ ප්‍රශ්නය මෙහි Type කරන්න. අපගේ FAQ සහ සේවා විස්තර අනුව ඔබට වහාම පිළිතුරු ලබා දෙනු ඇත.\n\n(ප්‍රධාන මෙනුවට යාමට *Menu* Type කරන්න)",
        nextFlow: "FAQ_FLOW",
        nextStep: "FAQ_ASK",
        sessionData: data,
      };
    }

    if (lower === "cancel" || lower.startsWith("2.") || lower === "2" || lower.includes("cancel")) {
      return await startCancelFlow(supabase, userId, phoneNumber, step, lang, welcomeSetting);
    }

    // Explicit request to return to Main Menu / Restart
    if (isHomeOrResetInput(trimmed, step) || lower === "3" || lower.startsWith("3.") || lower.includes("menu") || lower.includes("main menu")) {
      return {
        replyText: "Please choose your preferred language / කරුණාකර ඔබගේ භාෂාව තෝරන්න:",
        poll: getLanguagePoll(),
        sendTextWithPoll: true,
        nextFlow: "IDLE",
        nextStep: "LANGUAGE_CHOICE",
        sessionData: {},
      };
    }

    // AI Intent Classifier & Answer Engine for all other typed messages
    const aiResult = await classifyAndAnswerWithAi(
      supabase,
      userId,
      trimmed,
      pricingSettings,
      lang,
      session,
      phoneNumber
    );

    if (aiResult.action === "cancel") {
      return await startCancelFlow(supabase, userId, phoneNumber, step, lang, welcomeSetting);
    }
    if (aiResult.action === "main_menu") {
      return {
        replyText: "Please choose your preferred language / කරුණාකර ඔබගේ භාෂාව තෝරන්න:",
        poll: getLanguagePoll(),
        sendTextWithPoll: true,
        nextFlow: "IDLE",
        nextStep: "LANGUAGE_CHOICE",
        sessionData: {},
      };
    }

    const followUpNote = lang === "en"
      ? "\n\n💡 Feel free to ask another question or type *Menu* to return to main options."
      : "\n\n💡 ඔබට වෙනත් ප්‍රශ්නයක් ඇත්නම් Type කරන්න හෝ මෙනුවට යාමට *Menu* Type කරන්න.";

    let reply = aiResult.reply;
    if (!reply || aiResult.action === "continue_flow") {
      reply = lang === "en"
        ? `✅ Your booking (*${data.last_order_code || "Confirmed"}*) has been dispatched to nearby drivers. Our driver will contact you shortly.`
        : `✅ ඔබගේ Booking එක (*${data.last_order_code || "තහවුරු කරන ලදී"}*) ළඟම සිටින රියදුරු වෙත යොමු කර ඇත. රියදුරු මහතා ඔබව ඉක්මනින් සම්බන්ධ කර ගනු ඇත.`;
    }

    return {
      replyText: `${reply}${followUpNote}`,
      sendTextWithPoll: false,
      nextFlow: "IDLE",
      nextStep: "BOOKING_COMPLETED",
      sessionData: data,
    };
  }

  if (step === "CATEGORY_CHOICE" || (flow === "IDLE" && step !== "LANGUAGE_CHOICE" && step !== "WELCOME")) {
    if (isDirectCancelCommand) {
      return await startCancelFlow(supabase, userId, phoneNumber, step, lang, welcomeSetting);
    }
    const cat = detectServiceCategory(trimmed);

    // 1. Short Trip (Ride Now) -> Direct to Pickup (unchanged normal flow)
    if (cat === "ride_now") {
      data.service_type = "transport";
      data.booking_type = "now";
      data.is_multi_stop = false;
      const pickupPrompt = lang === "en"
        ? "📍 *Please enter your starting District and Town/Village* (e.g. Kalutara / Dodangoda)"
        : (lang === "ta"
            ? "📍 *நீங்கள் பயணம் தொடங்கும் மாவட்டம் மற்றும் ஊரைக் குறிப்பிடவும்* (எ.கா - களுத்துறை / தொடன்கொட)"
            : "📍 *ඔබ ගමන ආරම්භ කරන දිස්ත්‍රික්කය සහ ගම සඳහන් කරන්න* (උදා - කළුතර / දොඩන්ගොඩ)");
      return {
        replyText: pickupPrompt,
        nextFlow: "CAB_FLOW",
        nextStep: "CAB_PICKUP",
        sessionData: data,
      };
    }

    // 2. Long Distance Trip -> Ask Single Drop vs Multi-Stop Trip Poll first
    if (cat === "ride_schedule") {
      data.service_type = "transport";
      data.booking_type = "schedule";
      delete data.is_multi_stop;
      delete data.total_stops;
      delete data.stops;
      delete data.route_legs;
      return {
        replyText: getStepPromptText("CAB_FLOW", "CAB_DESTINATION_CHOICE", lang),
        poll: getDestinationTypePoll(lang),
        sendTextWithPoll: true,
        nextFlow: "CAB_FLOW",
        nextStep: "CAB_DESTINATION_CHOICE",
        sessionData: data,
      };
    }

    // 3. Rent a Car
    if (cat === "rent_a_car") {
      data.service_type = "rent_a_car";
      return {
        replyText: getStepPromptText("RENT_A_CAR_FLOW", "RENT_VEHICLE_CHOICE", lang),
        poll: getRentVehiclePoll(lang),
        sendTextWithPoll: true,
        nextFlow: "RENT_A_CAR_FLOW",
        nextStep: "RENT_VEHICLE_CHOICE",
        sessionData: data,
      };
    }

    // 4. Hire a Driver / Rider
    if (cat === "driver_hire") {
      data.service_type = "driver_hire";
      return {
        replyText: getStepPromptText("DRIVER_HIRE_FLOW", "DRIVER_VEHICLE_TYPE", lang),
        poll: getDriverVehicleTypePoll(lang),
        sendTextWithPoll: true,
        nextFlow: "DRIVER_HIRE_FLOW",
        nextStep: "DRIVER_VEHICLE_TYPE",
        sessionData: data,
      };
    }

    // 5. Ask a question
    if (cat === "ask_a_question") {
      data.service_type = "ask_a_question";
      return {
        replyText: getStepPromptText("FAQ_FLOW", "FAQ_ASK", lang),
        nextFlow: "FAQ_FLOW",
        nextStep: "FAQ_ASK",
        sessionData: data,
      };
    }

    // If user asked a question or typed a free-text trip/vehicle inquiry at the Main Menu,
    // answer via FAQ/AI without spamming the Category Poll on every message.
    const looksLikeTripInquiry = /\b(tour|van|car|bus|cab|tuk|bike|ac|non[\s-]?ac|pax|km|days?)\b|දවස්|දෙනෙක්|යන්න|ඉඳන්|සිට|වාහන|වෑන්|කාර්|බස්/i.test(trimmed);
    if (isPossibleQuestion(trimmed) || looksLikeTripInquiry) {
      const answer = await queryFaqsAndAi(
        supabase,
        userId,
        trimmed,
        pricingSettings,
        lang,
        handleAiFallback,
        session,
        phoneNumber
      );
      const followUpNote = lang === "en"
        ? "\n\n💡 Our team will assist you shortly. Type *Menu* anytime to open the booking options."
        : "\n\n💡 අපගේ නියෝජිතයෙකු ඉක්මනින් ඔබට සහය වනු ඇත. Booking මෙනුව විවෘත කිරීමට *Menu* Type කරන්න.";
      return {
        replyText: `${answer}${followUpNote}`,
        sendTextWithPoll: false,
        nextFlow: "IDLE",
        nextStep: "CATEGORY_CHOICE",
        sessionData: data,
      };
    }

    // Unrecognized selection: re-display Main Category Poll
    return {
      replyText: getStepPromptText("IDLE", "CATEGORY_CHOICE", lang),
      poll: getCategoryPoll(lang),
      nextFlow: "IDLE",
      nextStep: "CATEGORY_CHOICE",
      sessionData: data,
    };
  }

  // =========================================================================
  // 5. ROUTE TO MODULAR CATEGORY SUB-FILES
  // =========================================================================
  if (flow === "CAB_FLOW") {
    return await handleCabFlowStep(
      supabase,
      supabaseUrl,
      supabaseServiceKey,
      userId,
      phoneNumber,
      trimmed,
      messageType,
      rawPayload,
      step,
      data,
      lang,
      pricingSettings,
      systemSettings,
      sessionApiKey,
      invalidFallback
    );
  }

  if (flow === "DELIVERY_FLOW") {
    // Delivery flow is deprecated. Gracefully redirect to main menu
    return {
      replyText: getStepPromptText("IDLE", "CATEGORY_CHOICE", lang),
      poll: getCategoryPoll(lang),
      sendTextWithPoll: true,
      nextFlow: "IDLE",
      nextStep: "CATEGORY_CHOICE",
      sessionData: { language: lang },
    };
  }

  if (flow === "RENT_A_CAR_FLOW") {
    return await handleRentFlowStep(
      supabase,
      supabaseUrl,
      supabaseServiceKey,
      userId,
      phoneNumber,
      trimmed,
      step,
      data,
      lang,
      systemSettings,
      sessionApiKey,
      invalidFallback
    );
  }

  if (flow === "DRIVER_HIRE_FLOW") {
    return await handleDriverHireFlowStep(
      supabase,
      supabaseUrl,
      supabaseServiceKey,
      userId,
      phoneNumber,
      trimmed,
      step,
      data,
      lang,
      systemSettings,
      sessionApiKey,
      invalidFallback
    );
  }

  if (flow === "FAQ_FLOW") {
    return await handleFaqFlowStep(
      supabase,
      userId,
      trimmed,
      data,
      lang,
      pricingSettings,
      handleAiFallback,
      session,
      phoneNumber
    );
  }

  if (flow === "CANCEL_FLOW") {
    return await handleCancelFlowStep(
      supabase,
      supabaseUrl,
      supabaseServiceKey,
      userId,
      phoneNumber,
      trimmed,
      step,
      data,
      lang,
      systemSettings,
      sessionApiKey,
      invalidFallback
    );
  }

  // Default Fallback
  return {
    replyText: getWelcomeMessage(welcomeSetting),
    poll: getCategoryPoll(lang),
    nextFlow: "IDLE",
    nextStep: "CATEGORY_CHOICE",
    sessionData: {},
  };
}

export interface AiIntentResult {
  action: "answer_question" | "continue_flow" | "cancel" | "main_menu";
  reply: string;
}

export async function classifyAndAnswerWithAi(
  supabase: any,
  userId: string,
  userMessage: string,
  pricingSettings: PricingSettings,
  lang: SupportedLanguage = "si",
  session?: BotSessionState,
  phoneNumber?: string
): Promise<AiIntentResult> {
  const trimmed = (userMessage || "").trim();
  const lower = trimmed.toLowerCase();

  // Fast bypass for explicit reset or cancel commands
  if (isHomeOrResetInput(trimmed) || lower === "menu" || lower === "main menu") {
    return { action: "main_menu", reply: "" };
  }
  if (lower === "cancel" || lower === "cancel order" || lower === "cancel booking") {
    return { action: "cancel", reply: "" };
  }

  // 1. Fetch FAQs and topic-based AI Training knowledge in parallel
  let faqs: Array<{ question: string; answer: string; category?: string }> = [];
  let knowledgeText = "";
  try {
    const [faqRes, kbText] = await Promise.all([
      supabase
        .schema("central_cab")
        .from("faqs")
        .select("question, answer, category")
        .eq("is_active", true)
        .eq("user_id", userId),
      fetchKnowledgeBaseText(supabase, userId, trimmed),
    ]);
    if (!faqRes?.error && Array.isArray(faqRes?.data)) {
      faqs = faqRes.data;
    }
    knowledgeText = kbText;
  } catch (err) {
    console.warn("[classifyAndAnswerWithAi] Error fetching knowledge/faqs:", err);
  }

  let faqText = "No custom FAQs available in database.";
  if (faqs.length > 0) {
    faqText = faqs.map((f: any) => `Q: ${f.question}\nA: ${f.answer}`).join("\n\n");
  }

  let matchedFaqHint: { question: string; answer: string } | null = null;
  if (faqs.length > 0) {
    const cleanTokens = lower
      .replace(/[?!,.:;()_]/g, " ")
      .split(/\s+/)
      .filter((w) => w.length >= 2);

    let bestFaq: { question: string; answer: string } | null = null;
    let highestScore = 0;

    for (const f of faqs) {
      const qLower = (f.question || "").toLowerCase();
      const aLower = (f.answer || "").toLowerCase();

      if (qLower.includes(lower) || lower.includes(qLower)) {
        highestScore = 100;
        bestFaq = f;
        break;
      }

      let score = 0;
      for (const token of cleanTokens) {
        if (qLower.includes(token)) score += 3;
        else if (aLower.includes(token)) score += 1;
      }

      if (score > highestScore && score >= 2) {
        highestScore = score;
        bestFaq = f;
      }
    }

    // Always pass matched FAQ as a hint to OpenRouter so responses combine FAQs + AI Training topics naturally
    if (bestFaq && highestScore >= 2) {
      matchedFaqHint = bestFaq;
    }
  }

  // 2. Fetch Recent Conversation History (Last 10 messages)
  let recentChat: Array<{ role: string; content: string }> = [];
  if (phoneNumber) {
    try {
      const { data: convs } = await supabase
        .schema("central_cab")
        .from("conversations")
        .select("direction, message, created_at")
        .eq("user_id", userId)
        .eq("phone_number", phoneNumber)
        .order("created_at", { ascending: false })
        .limit(10);

      if (convs && convs.length > 0) {
        const chronological = convs.reverse();
        for (const c of chronological) {
          const raw = (c.message || "").trim();
          if (!raw) continue;
          if (raw.startsWith("[locationDetails") || (raw.startsWith("{") && raw.endsWith("}"))) continue;

          let text = raw;
          if (text.startsWith("[Poll]")) {
            text = text.replace(/^\[Poll\]\s*/i, "Options: ");
          }

          const role = c.direction === "inbound" ? "user" : "assistant";
          recentChat.push({ role, content: text });
        }

        if (recentChat.length > 0) {
          const last = recentChat[recentChat.length - 1];
          if (last.role === "user" && last.content.toLowerCase() === trimmed.toLowerCase()) {
            recentChat.pop();
          }
        }
      }
    } catch (err) {
      console.warn("[classifyAndAnswerWithAi] Error fetching conversations:", err);
    }
  }

  // 3. Build User Live Progress & Context
  let userLiveContext = "";
  if (session) {
    const d = session.session_data || {};
    const flowName = session.flow_type || "IDLE";
    const stepName = session.current_step || "WELCOME";

    let stepDescription = stepName;
    if (stepName === "CAB_TIMING_CHOICE") stepDescription = "Choosing between Ride Now (immediate) or Schedule Ride (advance reservation)";
    else if (stepName === "CAB_SCHEDULE_DATE") stepDescription = "Entering date for scheduled trip";
    else if (stepName === "CAB_SCHEDULE_TIME") stepDescription = "Entering time for scheduled trip";
    else if (stepName === "CAB_NAME") stepDescription = "Providing customer personal name";
    else if (stepName === "CAB_PHONE") stepDescription = "Confirming customer phone number";
    else if (stepName === "CAB_VEHICLE") stepDescription = "Selecting vehicle type (Motorbike, Three-wheeler, Car, Van, Lorry, Bus)";
    else if (stepName === "CAB_MODEL") stepDescription = "Selecting specific car/van model";
    else if (stepName === "CAB_PICKUP") stepDescription = "Sharing pickup location (GPS Pin / Google Maps link)";
    else if (stepName === "CAB_DROPOFF") stepDescription = "Sharing drop-off destination location";
    else if (stepName === "CAB_TRIP_TYPE") stepDescription = "Choosing One-Way or Round Trip";
    else if (stepName === "CAB_CONFIRM") stepDescription = "Reviewing calculated fare and confirming ride";
    else if (stepName === "BOOKING_COMPLETED") stepDescription = `Ride/order confirmed and dispatched to driver group! Order Code: ${d.last_order_code || "Confirmed"}`;
    else if (stepName === "RENT_VEHICLE_CHOICE") stepDescription = "Selecting rental vehicle";
    else if (stepName === "RENT_DURATION") stepDescription = "Specifying rental duration (days/weeks)";
    else if (stepName === "DELIVERY_CATEGORY") stepDescription = "Selecting delivery category (Food/Grocery/Medicine/Parcel)";
    else if (stepName === "DELIVERY_ITEMS") stepDescription = "Listing items to purchase or deliver";
    else if (stepName === "DELIVERY_VEHICLE") stepDescription = "Selecting delivery vehicle (Motorbike or Three-wheeler)";
    else if (stepName === "DELIVERY_LOCATION") stepDescription = "Providing delivery drop-off location";
    else if (stepName === "DRIVER_VEHICLE_TYPE") stepDescription = "Selecting vehicle type for hiring a driver/rider (Car, Van, Bike, Lorry)";
    else if (stepName === "DRIVER_NAME") stepDescription = "Entering customer name for driver hire";
    else if (stepName === "DRIVER_PHONE") stepDescription = "Entering contact phone for driver hire";
    else if (stepName === "DRIVER_DATE_DURATION") stepDescription = "Specifying required date and duration for driver hire";
    else if (stepName === "DRIVER_PICKUP") stepDescription = "Specifying departure / pickup location (From) for driver hire";
    else if (stepName === "DRIVER_DROPOFF") stepDescription = "Specifying destination / dropoff location (To) for driver hire";
    else if (stepName === "DRIVER_ROUTE") stepDescription = "Specifying trip route or multi-destination stops for driver hire";
    else if (stepName === "DRIVER_CONFIRM") stepDescription = "Reviewing driver hire summary details and confirming request";

    userLiveContext = `
=== CURRENT CUSTOMER LIVE BOOKING STATE ===
- Active Service Flow: ${flowName}
- Current Stage / Step: ${stepDescription}
- Booking Timing: ${d.booking_type === "schedule" ? "Scheduled / Advance Ride" : (d.booking_type === "now" ? "Immediate Ride Now" : "Not yet selected")}
- Customer Name: ${d.customer_name || "Not entered yet"}
- Customer Contact: ${d.customer_phone || phoneNumber || "Not entered yet"}
- Selected Vehicle: ${d.vehicle_key ? `${d.vehicle_key.toUpperCase()}${d.selected_model ? ` (${d.selected_model})` : ""}` : (d.driver_vehicle_type || "Not selected yet")}
- Driver For Vehicle: ${d.driver_vehicle_type || d.vehicle_name || "Not applicable"}
- Driver Duration: ${d.driver_date_duration || "Not applicable"}
- Route / Path: ${d.route_summary || d.route || d.pickup_text || "Not set yet"}
- Pickup Location: ${d.pickup_text || "Not set yet"}
- Dropoff Location: ${d.dropoff_text || "Not set yet"}
- Scheduled Time: ${d.scheduled_time || "None"}
- Trip Type: ${d.trip_type ? (d.trip_type === "round_trip" ? "Round Trip (Return journey)" : "One-Way") : "Not selected yet"}
- Confirmed Order Code: ${d.last_order_code || "None"}
`;
  }

  // 4. Matched FAQ candidate section
  const matchedFaqSection = matchedFaqHint ? `
=== HIGH RELEVANCE DATABASE FAQ MATCH ===
Question: ${matchedFaqHint.question}
Answer: ${matchedFaqHint.answer}
` : "";

  // 5. Vehicle Models (Names only - NO base prices or rates)
  const carModels = (pricingSettings.car?.models || []).map((m: any) => m.name).join(", ") || "Alto, WagonR, Prius, Axio, Aqua";
  const vanModels = (pricingSettings.van?.models || []).map((m: any) => m.name).join(", ") || "KDH (High Roof / Flat Roof), Caravan, Dolphin";
  const lorryModels = (pricingSettings.lorry?.models || []).map((m: any) => m.name).join(", ") || "Dimo Batta, Canter, Light Trucks";

  const vehicleModelsContext = `
=== AVAILABLE VEHICLE MODELS ===
- Car Models: ${carModels}
- Van Models: ${vanModels}
- Lorry Models: ${lorryModels}
`;

  const serviceKnowledge = `
=== CENTRAL CABS & DELIVERY SERVICE SPECIFICATIONS ===
1. Transport / Hire Cabs:
- Two Distinct Booking Options:
  a) 'ළඟ ගමනක් යන්න' (Ride Now / Local Trips): Immediate instant travel. Allowed vehicles: Motorbike (1 passenger), Three-wheeler (up to 3 passengers).
  b) 'දුර ගමනක් යන්න' (Ride Later / Scheduled Trips): Advance booking with date and time. Allowed vehicles: Car (4 passengers, AC), Van (6-14 passengers, AC), Lorry (Goods/House shifting), Bus (20-54 passengers).
- Trip Types: One-Way or Round Trip (Up & Down return journey).
- Booking Confirmation & Driver Dispatch: Once confirmed, order is dispatched to verified driver groups. A nearby driver will call or arrive within 5 to 10 minutes.
- Travel Time / Duration: In Sri Lanka, road travel speed averages approximately 40-50 km/h. For instance, 100-120 km takes roughly 2.5 to 3.5 hours.
- Cancellation: Free cancellation anytime before the driver arrives by typing "cancel" or "අවලංගු".
- Payment: Cash to driver or Bank Transfer.

2. Rent a Car:
- Self-drive or with driver rentals. Customer selects vehicle and rental duration. Dedicated rental agent contacts customer directly with photos, pricing, and deposit details.

3. Delivery Service:
- Food, groceries, pharmacy/medicine, parcels. Verified Delivery Rider assigned after shop pickup confirmation.

4. Driver & Rider Hire Service:
- Hire a personal driver or rider for customer's vehicle (Car, Van, Bike, Lorry).
- Customer provides date, duration (e.g. 1 day, 2 days), and route (e.g. Batticaloa to Kandy and Jaffna).
- A verified driver/rider is manually assigned and dispatched by the central admin office.
`;

  const langRule = lang === "en"
    ? "CRITICAL LANGUAGE RULE: If action is 'answer_question', write your reply in clear, polite English."
    : "CRITICAL LANGUAGE RULE: If action is 'answer_question', write your reply in natural, polite Sinhala using Sinhala script (සිංහල).";

  const systemPrompt = `You are the intelligent intent classifier and virtual assistant for Ceylon Central Cabs & Delivery.
The customer's message: "${trimmed}"

${userLiveContext}

${matchedFaqSection}

${serviceKnowledge}

${vehicleModelsContext}

=== STRICT PRICING & RATE POLICY ===
- You do NOT know or calculate vehicle base prices, per-kilometer rates, coverage distances, or estimated total trip fares unless explicitly stated in the AI TRAINING KNOWLEDGE BASE or VERIFIED DATABASE FAQS below.
- DO NOT invent or guess any prices, per-km rates, or fare numbers.
- Trip fare calculation is performed automatically by the Central Cabs booking engine upon receiving the customer's pickup and drop-off locations.
- If a customer asks about prices, rates, or fares, inform them that the exact fare is calculated automatically by the system when they share their pickup and destination locations, OR answer strictly from the AI TRAINING KNOWLEDGE BASE / VERIFIED DATABASE FAQS below if an exact matching policy exists.

${knowledgeText ? `=== AI TRAINING KNOWLEDGE BASE (TOPICS & NOTES) ===\n${knowledgeText}\n\n` : ""}=== VERIFIED DATABASE FAQS ===
${faqText}

=== TOOL CALLING & INTENT CLASSIFICATION INSTRUCTIONS ===
Evaluate the customer's message in the context of their CURRENT LIVE BOOKING STATE and chat history.
Customers frequently write in Singlish (Sinhala in English script, e.g. "Kochchara welawak yaida", "Car eke AC thiyeda?", "Kiyada yanne?"), English, or Sinhala.

You MUST return a JSON object with this exact schema:
{
  "action": "answer_question" | "continue_flow" | "cancel" | "main_menu",
  "reply": "string"
}

Actions:
1. "answer_question":
   The customer is asking a doubt, question, travel duration inquiry (e.g. "Kochchara welawak yaida", "how long will it take?"), driver arrival inquiry (e.g. "driver kawadda enne?"), vehicle feature question, payment question, or asking why an input is needed (e.g. "Thanagannadha avashava Enna").
   - Answer directly and helpfully in "reply" in 1-3 sentences strictly based on the AI TRAINING KNOWLEDGE BASE (TOPICS & NOTES), VERIFIED DATABASE FAQS, and service specifications above. Combine relevant details naturally if needed.
   - Do NOT quote unauthorized base prices, per-km rates, or invent pricing numbers that are not explicitly written above.
   - If asking about travel time/duration, use their route distance and Sri Lankan conditions (approx 40-50 km/h) to provide a helpful, realistic estimate, and reassure them that the driver will call in 5-10 minutes.
   - If asking when driver will arrive or call, explain that their order has been dispatched and a nearby driver will call within 5-10 minutes.
   - Follow ${langRule}.

2. "continue_flow":
   The customer is NOT asking a question. They are attempting to answer the current booking step (e.g. typing an address name like "Galle Face Green" at drop-off step, or typing their personal name like "Kapi" at name step, or typing a date/time). Set "reply" to "".

3. "cancel":
   The customer explicitly demands or insists to cancel their active booking or order (e.g. "cancel my booking", "cancel it", "danma cancel karanna"). Set "reply" to "".

4. "main_menu":
   The customer explicitly requests to go back to the main menu or home (e.g. "menu", "home", "main menu"). Set "reply" to "".

OUTPUT ONLY THE JSON OBJECT. No markdown code blocks, no backticks, no extra explanations.`;

  const messages: Array<{ role: string; content: string }> = [
    { role: "system", content: systemPrompt },
    ...recentChat,
    { role: "user", content: trimmed }
  ];

  const openRouterApiKey = Deno.env.get("OPENROUTER_API_KEY_CENTRAL_CAB") || Deno.env.get("OPENROUTER_API_KEY");
  const openRouterModel = Deno.env.get("OPENROUTER_MODEL_CENTRAL_CAB") || "google/gemini-3.1-flash-lite";

  try {
    let rawText = "";
    if (openRouterApiKey) {
      try {
        const res = await fetch("https://openrouter.ai/api/v1/chat/completions", {
          method: "POST",
          headers: {
            Authorization: `Bearer ${openRouterApiKey}`,
            "Content-Type": "application/json",
            "HTTP-Referer": "https://centralcabs.buildstart.io",
            "X-Title": "Central Cabs WhatsApp Bot",
          },
          body: JSON.stringify({
            model: openRouterModel,
            messages,
            temperature: 0.4,
            max_tokens: 800,
          }),
          signal: AbortSignal.timeout(10000),
        });
        if (res.ok) {
          const j = await res.json();
          rawText = j.choices?.[0]?.message?.content || "";
        } else {
          console.warn("[classifyAndAnswerWithAi] OpenRouter HTTP error:", res.status, await res.text());
        }
      } catch (orErr) {
        console.warn("[classifyAndAnswerWithAi] OpenRouter error:", orErr);
      }
    } else {
      console.warn("[classifyAndAnswerWithAi] OPENROUTER_API_KEY_CENTRAL_CAB / OPENROUTER_API_KEY is not configured.");
    }

    let cleaned = rawText.trim();
    if (cleaned.startsWith("```")) {
      cleaned = cleaned.replace(/^```[a-z]*\n?/i, "").replace(/\n?```$/i, "").trim();
    }

    const parsed = JSON.parse(cleaned);
    if (parsed && typeof parsed.action === "string") {
      return {
        action: parsed.action as any,
        reply: parsed.reply || ""
      };
    }
  } catch (err) {
    console.warn("[classifyAndAnswerWithAi] AI call or JSON parse error:", err);
  }

  // Graceful Offline / Unit Test Fallback
  if (matchedFaqHint) {
    return { action: "answer_question", reply: matchedFaqHint.answer };
  }

  if (isPossibleQuestion(trimmed)) {
    const fallbackAnswer = lang === "en"
      ? "💡 Our customer agent or driver will contact you shortly to provide the necessary details."
      : "💡 අපගේ නියෝජිතයෙකු හෝ රියදුරු මහතා ඔබව ඉක්මනින් සම්බන්ධ කරගෙන අවශ්‍ය විස්තර ලබා දෙනු ඇත.";
    return { action: "answer_question", reply: fallbackAnswer };
  }

  return { action: "continue_flow", reply: "" };
}

async function handleAiFallback(
  supabase: any,
  userId: string,
  userMessage: string,
  fallbackErrorPrompt: string,
  pricingSettings: PricingSettings,
  lang: SupportedLanguage = "si",
  session?: BotSessionState,
  phoneNumber?: string,
  matchedFaqHint?: { question: string; answer: string } | null
): Promise<string> {
  const result = await classifyAndAnswerWithAi(
    supabase,
    userId,
    userMessage,
    pricingSettings,
    lang,
    session,
    phoneNumber
  );
  if (result.action === "cancel") return "INTENT_CANCEL_ORDER";
  if (result.action === "continue_flow") return "NOT_A_QUESTION";
  if (result.action === "main_menu") return "INTENT_MAIN_MENU";
  return result.reply || "NOT_A_QUESTION";
}
