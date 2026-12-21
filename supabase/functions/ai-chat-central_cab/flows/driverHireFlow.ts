// ============================================================================
// Central Cabs - Category Sub-File: Driver & Rider Hire Flow
// Handles customer requests to hire a personal driver or rider
// ============================================================================

import { CabSystemSettings } from "../adminHandler.ts";
import {
  SupportedLanguage,
  isAffirmativeInput,
  isNegativeInput,
  isHomeOrResetInput,
  getLanguagePoll,
  getCategoryPoll,
  getBookingConfirmPoll,
  getPostBookingPoll,
  getStepPromptText,
  getBookingSuccessMessage,
  getDriverVehicleTypePoll,
  getDriverHireSummaryCard,
} from "../i18n.ts";
import { StepProcessResult } from "./types.ts";
import {
  generateOrderCode,
  saveOrderToDatabase,
  broadcastBooking,
  runInBackground,
} from "./cabFlow.ts";

export interface ParsedRouteResult {
  pickup: string;
  dropoff: string;
  stops: string[];
  summary: string;
  district?: string;
}

/**
 * Intelligent AI route parser using Gemini via AI_GENERATE_URL with robust regex fallback.
 * Formats multi-destination routes (e.g. "batticaloa to kandy and kandy to jaffna") into
 * structured pickup, dropoff, intermediate stops, and a clean summary like "Batticaloa ➔ Kandy ➔ Jaffna".
 */
export async function parseDriverHireRouteWithAi(
  rawInput: string
): Promise<ParsedRouteResult> {
  const trimmed = (rawInput || "").trim();
  if (!trimmed) {
    return { pickup: "N/A", dropoff: "N/A", stops: [], summary: "N/A" };
  }

  const fallbackParse = (): ParsedRouteResult => {
    const normalized = trimmed
      .replace(/\s+and\s+/gi, " to ")
      .replace(/\s+then\s+/gi, " to ")
      .replace(/\s+via\s+/gi, " to ")
      .replace(/\s*->\s*/g, " to ")
      .replace(/\s*➔\s*/g, " to ")
      .replace(/\s*—\s*/g, " to ")
      .replace(/\bfrom\s+/i, "");

    const segments = normalized
      .split(/\s+to\s+|\s*,\s*to\s*/i)
      .map((s) => s.trim().replace(/^[,\-–—\s]+|[,\-–—\s]+$/g, ""))
      .filter((s) => s.length >= 2);

    const cleanSegments: string[] = [];
    for (const seg of segments) {
      if (cleanSegments.length === 0 || cleanSegments[cleanSegments.length - 1].toLowerCase() !== seg.toLowerCase()) {
        cleanSegments.push(seg);
      }
    }

    if (cleanSegments.length >= 2) {
      const pickup = cleanSegments[0];
      const dropoff = cleanSegments[cleanSegments.length - 1];
      const stops = cleanSegments.slice(1, -1);
      const summary = cleanSegments.join(" ➔ ");
      return {
        pickup,
        dropoff,
        stops,
        summary,
        district: pickup.toLowerCase().includes("batticaloa") || dropoff.toLowerCase().includes("batticaloa") ? "Batticaloa" : undefined,
      };
    }

    return {
      pickup: trimmed,
      dropoff: "N/A",
      stops: [],
      summary: trimmed,
    };
  };

  const openRouterApiKey = Deno.env.get("OPENROUTER_API_KEY_CENTRAL_CAB") || Deno.env.get("OPENROUTER_API_KEY") || "";
  const openRouterModel = Deno.env.get("OPENROUTER_MODEL_CENTRAL_CAB") || "google/gemini-3.1-flash-lite";
  const aiGenerateUrl = Deno.env.get("AI_GENERATE_URL") || "https://ykzefldgpynswokdijur.supabase.co/functions/v1/ai-generate";
  const botApiKey = Deno.env.get("BOT_API_KEY") || "";

  if (!openRouterApiKey && (!aiGenerateUrl || !botApiKey)) {
    return fallbackParse();
  }

  try {
    const prompt = `You are a Sri Lanka Route and Trip Analyzer for Ceylon Central Cabs.
Given the customer's route input for hiring a driver/rider:
1. Extract the initial departure / pickup location ("pickup").
2. Extract the final destination / dropoff location ("dropoff").
3. Extract any intermediate via / stop locations as an array ("stops"). If none, return [].
4. Provide a clean, elegant route summary string ("summary"), e.g., "Batticaloa ➔ Kandy ➔ Jaffna".
5. Identify the primary district in Sri Lanka ("district") if identifiable from the route.

Customer Route Input: "${trimmed}"

Return STRICTLY raw JSON (no markdown, no backticks):
{
  "pickup": "string",
  "dropoff": "string",
  "stops": ["string"],
  "summary": "string",
  "district": "string"
}`;

    let rawText = "";
    if (openRouterApiKey) {
      try {
        const res = await fetch("https://openrouter.ai/api/v1/chat/completions", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${openRouterApiKey}`,
            "HTTP-Referer": "https://centralcabs.buildstart.io",
            "X-Title": "Central Cabs Route Parser",
          },
          body: JSON.stringify({
            model: openRouterModel,
            messages: [{ role: "user", content: prompt }],
            temperature: 0.2,
            max_tokens: 500,
          }),
          signal: AbortSignal.timeout(6000),
        });
        if (res.ok) {
          const resData = await res.json();
          rawText = resData?.choices?.[0]?.message?.content || "";
        } else {
          console.warn("[parseDriverHireRouteWithAi] OpenRouter HTTP error:", res.status);
        }
      } catch (orErr) {
        console.warn("[parseDriverHireRouteWithAi] OpenRouter error:", orErr);
      }
    }

    if (!rawText && aiGenerateUrl && botApiKey) {
      const res = await fetch(aiGenerateUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-bot-key": botApiKey,
          "x-bot-api-key": botApiKey,
          Authorization: `Bearer ${botApiKey}`,
        },
        body: JSON.stringify({
          model: "google/gemini-2.5-flash",
          messages: [{ role: "user", content: prompt }],
          temperature: 0.2,
          maxTokens: 500,
        }),
        signal: AbortSignal.timeout(6000),
      });

      if (!res.ok) {
        console.warn("[parseDriverHireRouteWithAi] HTTP error:", res.status);
        return fallbackParse();
      }

      const resData = await res.json();
      rawText = resData?.text || resData?.choices?.[0]?.message?.content || "";
    }
    if (!rawText) return fallbackParse();

    let cleaned = rawText.trim();
    if (cleaned.startsWith("```")) {
      cleaned = cleaned.replace(/^```[a-z]*\n?/i, "").replace(/\n?```$/i, "").trim();
    }

    const parsed = JSON.parse(cleaned);
    if (parsed && typeof parsed.pickup === "string" && parsed.pickup.trim()) {
      return {
        pickup: parsed.pickup.trim(),
        dropoff: (parsed.dropoff || "").trim() || "N/A",
        stops: Array.isArray(parsed.stops) ? parsed.stops.map((s: any) => String(s).trim()).filter(Boolean) : [],
        summary: (parsed.summary || "").trim() || `${parsed.pickup} ➔ ${parsed.dropoff || ""}`,
        district: (parsed.district || "").trim() || undefined,
      };
    }
  } catch (err) {
    console.warn("[parseDriverHireRouteWithAi] Exception:", err);
  }

  return fallbackParse();
}

export async function handleDriverHireFlowStep(
  supabase: any,
  supabaseUrl: string,
  supabaseServiceKey: string,
  userId: string,
  phoneNumber: string,
  trimmed: string,
  step: string,
  data: any,
  lang: SupportedLanguage,
  systemSettings: CabSystemSettings,
  sessionApiKey: string,
  invalidFallback: (prompt: string, poll?: any) => Promise<StepProcessResult>
): Promise<StepProcessResult> {
  const lower = (trimmed || "").toLowerCase().trim();

  switch (step) {
    // 1. Vehicle / Driver Type Selection
    case "DRIVER_VEHICLE_TYPE": {
      let driverType = "Car Driver (කාර් ඩ්‍රයිවර්)";
      let vehicleName = "Car Driver";
      let vehicleKey = "car";
      if (lower === "2" || lower.startsWith("2.") || lower.includes("van") || lower.includes("වෑන්")) {
        driverType = "Van Driver (වෑන් ඩ්‍රයිවර්)";
        vehicleName = "Van Driver";
        vehicleKey = "van";
      } else if (lower === "3" || lower.startsWith("3.") || lower.includes("bike") || lower.includes("rider") || lower.includes("බයික්") || lower.includes("රයිඩර්")) {
        driverType = "Bike Rider (බයික් රයිඩර්)";
        vehicleName = "Bike Rider";
        vehicleKey = "motorbike";
      } else if (lower === "4" || lower.startsWith("4.") || lower.includes("lorry") || lower.includes("truck") || lower.includes("ලොරි")) {
        driverType = "Lorry / Heavy Driver (ලොරි ඩ්‍රයිවර්)";
        vehicleName = "Lorry / Heavy Driver";
        vehicleKey = "lorry";
      } else if (lower === "1" || lower.startsWith("1.") || lower.includes("car") || lower.includes("කාර්")) {
        driverType = "Car Driver (කාර් ඩ්‍රයිවර්)";
        vehicleName = "Car Driver";
        vehicleKey = "car";
      } else if (trimmed.length >= 2) {
        driverType = trimmed;
        vehicleName = trimmed;
      }

      data.driver_vehicle_type = driverType;
      data.vehicle_type = driverType;
      data.vehicle_name = vehicleName;
      data.vehicle_key = vehicleKey;
      data.service_type = "driver_hire";

      return {
        replyText: getStepPromptText("DRIVER_HIRE_FLOW", "DRIVER_NAME", lang),
        nextFlow: "DRIVER_HIRE_FLOW",
        nextStep: "DRIVER_NAME",
        sessionData: data,
      };
    }

    // 2. Customer Name
    case "DRIVER_NAME": {
      if (!trimmed || trimmed.length < 2) {
        return await invalidFallback(getStepPromptText("DRIVER_HIRE_FLOW", "DRIVER_NAME", lang));
      }
      data.customer_name = trimmed;

      return {
        replyText: getStepPromptText("DRIVER_HIRE_FLOW", "DRIVER_PHONE", lang),
        nextFlow: "DRIVER_HIRE_FLOW",
        nextStep: "DRIVER_PHONE",
        sessionData: data,
      };
    }

    // 3. Contact Phone Number
    case "DRIVER_PHONE": {
      const cleanInput = (trimmed || "").replace(/[^\d+]/g, "");
      const finalPhone = cleanInput.length >= 7 ? cleanInput : phoneNumber;
      data.customer_phone = finalPhone;
      data.customer_whatsapp = phoneNumber;

      return {
        replyText: getStepPromptText("DRIVER_HIRE_FLOW", "DRIVER_DATE_DURATION", lang),
        nextFlow: "DRIVER_HIRE_FLOW",
        nextStep: "DRIVER_DATE_DURATION",
        sessionData: data,
      };
    }

    // 4. Date Needed & Duration (Days)
    case "DRIVER_DATE_DURATION": {
      if (!trimmed || trimmed.length < 2) {
        return await invalidFallback(getStepPromptText("DRIVER_HIRE_FLOW", "DRIVER_DATE_DURATION", lang));
      }
      data.driver_date_duration = trimmed;
      data.scheduled_time = trimmed;

      return {
        replyText: getStepPromptText("DRIVER_HIRE_FLOW", "DRIVER_PICKUP", lang),
        nextFlow: "DRIVER_HIRE_FLOW",
        nextStep: "DRIVER_PICKUP",
        sessionData: data,
      };
    }

    // 5. Departure / Pickup Location (From)
    case "DRIVER_PICKUP": {
      if (!trimmed || trimmed.length < 2) {
        return await invalidFallback(getStepPromptText("DRIVER_HIRE_FLOW", "DRIVER_PICKUP", lang));
      }
      data.pickup_text = trimmed;
      data.pickup_address = trimmed;

      return {
        replyText: getStepPromptText("DRIVER_HIRE_FLOW", "DRIVER_DROPOFF", lang),
        nextFlow: "DRIVER_HIRE_FLOW",
        nextStep: "DRIVER_DROPOFF",
        sessionData: data,
      };
    }

    // 6. Destination / Drop-off Location (To)
    case "DRIVER_DROPOFF": {
      if (!trimmed || trimmed.length < 2) {
        return await invalidFallback(getStepPromptText("DRIVER_HIRE_FLOW", "DRIVER_DROPOFF", lang));
      }

      data.dropoff_text = trimmed;
      data.dropoff_address = trimmed;

      // Combine Pickup (From) and Destination (To) to parse multi-stops and summary
      const rawCombinedRoute = `${data.pickup_text || ""} to ${trimmed}`.trim();
      const parsedRoute = await parseDriverHireRouteWithAi(rawCombinedRoute);

      data.pickup_text = parsedRoute.pickup && parsedRoute.pickup !== "N/A" ? parsedRoute.pickup : (data.pickup_text || trimmed);
      data.dropoff_text = parsedRoute.dropoff && parsedRoute.dropoff !== "N/A"
        ? `${parsedRoute.dropoff}${parsedRoute.stops && parsedRoute.stops.length > 0 ? ` (via ${parsedRoute.stops.join(", ")})` : ""}`
        : trimmed;
      data.pickup_address = data.pickup_text;
      data.dropoff_address = data.dropoff_text;
      data.route = parsedRoute.summary || `${data.pickup_text} ➔ ${data.dropoff_text}`;
      data.route_summary = data.route;
      if (parsedRoute.district) {
        data.district = parsedRoute.district;
        data.district_village = parsedRoute.district;
      }
      data.distance_km = 0;
      data.total_fare = 0;

      const summaryCard = getDriverHireSummaryCard(data, lang);

      return {
        replyText: summaryCard,
        poll: getBookingConfirmPoll(lang),
        sendTextWithPoll: true,
        nextFlow: "DRIVER_HIRE_FLOW",
        nextStep: "DRIVER_CONFIRM",
        sessionData: data,
      };
    }

    // Fallback: Legacy single-step route
    case "DRIVER_ROUTE": {
      if (!trimmed || trimmed.length < 2) {
        return await invalidFallback(getStepPromptText("DRIVER_HIRE_FLOW", "DRIVER_ROUTE", lang));
      }

      // Intelligent AI extraction for route, pickup, dropoff, and multi-stops
      const parsedRoute = await parseDriverHireRouteWithAi(trimmed);

      data.route = parsedRoute.summary || trimmed;
      data.route_summary = parsedRoute.summary || trimmed;
      data.pickup_text = parsedRoute.pickup || trimmed;
      data.dropoff_text = parsedRoute.dropoff && parsedRoute.dropoff !== "N/A"
        ? `${parsedRoute.dropoff}${parsedRoute.stops && parsedRoute.stops.length > 0 ? ` (via ${parsedRoute.stops.join(", ")})` : ""}`
        : "N/A";
      data.pickup_address = data.pickup_text;
      data.dropoff_address = data.dropoff_text;
      if (parsedRoute.district) {
        data.district = parsedRoute.district;
        data.district_village = parsedRoute.district;
      }
      data.distance_km = 0;
      data.total_fare = 0;

      const summaryCard = getDriverHireSummaryCard(data, lang);

      return {
        replyText: summaryCard,
        poll: getBookingConfirmPoll(lang),
        sendTextWithPoll: true,
        nextFlow: "DRIVER_HIRE_FLOW",
        nextStep: "DRIVER_CONFIRM",
        sessionData: data,
      };
    }

    // 6. Confirmation Step (Yes / No / Home)
    case "DRIVER_CONFIRM": {
      if (isAffirmativeInput(trimmed)) {
        if (data.order_code) {
          return {
            replyText: getBookingSuccessMessage(data.order_code, lang, "driver_hire"),
            poll: getPostBookingPoll(lang),
            sendTextWithPoll: true,
            nextFlow: "IDLE",
            nextStep: "BOOKING_COMPLETED",
            sessionData: { language: lang, last_order_code: data.order_code },
          };
        }

        const orderCode = await generateOrderCode(supabase, userId, "driver_hire");
        data.order_code = orderCode;
        data.customer_phone = data.customer_phone || phoneNumber;
        data.customer_whatsapp = phoneNumber;
        data.customer_name = data.customer_name || "Customer";
        data.service_type = "driver_hire";

        // Update session in DB
        await supabase
          .schema("central_cab")
          .from("bot_sessions")
          .upsert({
            phone_number: phoneNumber,
            user_id: userId,
            flow_type: "IDLE",
            current_step: "BOOKING_COMPLETED",
            session_data: { language: lang, last_order_code: orderCode },
            last_interaction: new Date().toISOString(),
            updated_at: new Date().toISOString(),
          });

        // Save to central_cab.orders
        await saveOrderToDatabase(supabase, userId, "driver_hire", data);

        // Alert Admin on WhatsApp in background
        runInBackground(
          broadcastBooking(
            supabaseUrl,
            supabaseServiceKey,
            sessionApiKey,
            orderCode,
            "Driver Hire",
            data,
            systemSettings,
            userId
          )
        );

        return {
          replyText: getBookingSuccessMessage(orderCode, lang, "driver_hire"),
          poll: getPostBookingPoll(lang),
          sendTextWithPoll: true,
          nextFlow: "IDLE",
          nextStep: "BOOKING_COMPLETED",
          sessionData: { language: lang, last_order_code: orderCode },
        };
      } else if (isNegativeInput(trimmed)) {
        const cancelMsg = lang === "en" ? "❌ Driver Hire request cancelled.\n\n" : "❌ රයිඩර් / ඩ්‍රයිවර් ඉල්ලීම අවලංගු කරන ලදී.\n\n";
        return {
          replyText: cancelMsg + getStepPromptText("IDLE", "CATEGORY_CHOICE", lang),
          poll: getCategoryPoll(lang),
          nextFlow: "IDLE",
          nextStep: "CATEGORY_CHOICE",
          sessionData: { language: lang },
        };
      } else if (isHomeOrResetInput(trimmed, "DRIVER_CONFIRM")) {
        return {
          replyText: "Please choose your preferred language / කරුණාකර ඔබගේ භාෂාව තෝරන්න:",
          poll: getLanguagePoll(),
          sendTextWithPoll: true,
          nextFlow: "IDLE",
          nextStep: "LANGUAGE_CHOICE",
          sessionData: {},
        };
      } else {
        return await invalidFallback(
          getDriverHireSummaryCard(data, lang),
          getBookingConfirmPoll(lang)
        );
      }
    }

    default: {
      return {
        replyText: getStepPromptText("DRIVER_HIRE_FLOW", "DRIVER_VEHICLE_TYPE", lang),
        poll: getDriverVehicleTypePoll(lang),
        sendTextWithPoll: true,
        nextFlow: "DRIVER_HIRE_FLOW",
        nextStep: "DRIVER_VEHICLE_TYPE",
        sessionData: data,
      };
    }
  }
}
