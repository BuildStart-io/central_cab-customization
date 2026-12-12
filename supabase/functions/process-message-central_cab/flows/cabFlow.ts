// ============================================================================
// Central Cabs - Category Sub-File: Transport Flow (Cab / Hire / Ride)
// Handles "Ride Now" (immediate) & "Schedule Ride" (advance reservation)
// ============================================================================

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import {
  getGoogleMapsDistance,
  getMultiStopRoutingDistance,
  calculateFare,
  normalizeVehicleKey,
  getVehicleDisplayName,
  PricingSettings,
  VehicleModel,
  LocationInput,
  FareCalculationResult,
  buildGoogleMapsLink,
  formatLocationDisplay,
  resolveLocationCoords,
  isValidLocationInput,
  isGoogleMapsUrl,
} from "../pricingEngine.ts";
import { CabSystemSettings } from "../adminHandler.ts";
import {
  SupportedLanguage,
  isAffirmativeInput,
  isNegativeInput,
  isHomeOrResetInput,
  isTimingNowChoice,
  isTimingScheduleChoice,
  isSingleDestinationChoice,
  isMultiDestinationChoice,
  getLanguagePoll,
  getCategoryPoll,
  getDestinationTypePoll,
  getMultiDestinationNotice,
  getReturnToMenuPoll,
  getVehiclePoll,
  getAllVehiclesPoll,
  getVehicleModelPoll,
  getTripTypePoll,
  getDropoffHelpPoll,
  getDropoffHelpGuide,
  getDropoffDirectLinkPrompt,
  getLocationRejectMessage,
  formatLocationLinkForCustomer,
  getBookingConfirmPoll,
  getPriceInterestPoll,
  getBookingConfirmManualPrompt,
  getPostBookingPoll,
  getStepPromptText,
  getBookingSummaryCard,
  getBookingSuccessMessage,
} from "../i18n.ts";
import { extractNaturalDate, extractNaturalTime } from "./dateExtractor.ts";
import { StepProcessResult } from "./types.ts";

/**
 * Computes the per-km extra charge using effective trip distance (2x for round_trip).
 */
// Return the configured vehicle/model per_km_rate from Settings (never divide surcharge-inflated totalFare by distance)
function computeExtraKmRate(
  _totalFare: number,
  _distanceKm: number,
  _tripType: string,
  configuredPerKmRate: number
): number {
  return configuredPerKmRate > 0 ? Math.round(configuredPerKmRate) : 120;
}

export async function handleCabFlowStep(
  supabase: any,
  supabaseUrl: string,
  supabaseServiceKey: string,
  userId: string,
  phoneNumber: string,
  trimmed: string,
  messageType: string,
  rawPayload: any,
  step: string,
  data: any,
  lang: SupportedLanguage,
  pricingSettings: PricingSettings,
  systemSettings: CabSystemSettings,
  sessionApiKey: string,
  invalidFallback: (prompt: string, poll?: any) => Promise<StepProcessResult>
): Promise<StepProcessResult> {
  const lower = trimmed.toLowerCase();

  switch (step) {
    case "CAB_TIMING_CHOICE": {
      if (isTimingNowChoice(trimmed)) {
        data.booking_type = "now";
        data.scheduled_time = "Immediate / Now";
        return {
          replyText: getStepPromptText("CAB_FLOW", "CAB_NAME", lang),
          nextFlow: "CAB_FLOW",
          nextStep: "CAB_NAME",
          sessionData: data,
        };
      } else if (isTimingScheduleChoice(trimmed)) {
        data.booking_type = "schedule";
        return {
          replyText: getStepPromptText("CAB_FLOW", "CAB_DESTINATION_CHOICE", lang),
          poll: getDestinationTypePoll(lang),
          sendTextWithPoll: true,
          nextFlow: "CAB_FLOW",
          nextStep: "CAB_DESTINATION_CHOICE",
          sessionData: data,
        };
      } else {
        return await invalidFallback(
          getStepPromptText("CAB_FLOW", "CAB_TIMING_CHOICE", lang)
        );
      }
    }

    case "CAB_DESTINATION_CHOICE": {
      if (isSingleDestinationChoice(trimmed)) {
        data.destination_type = "single";
        data.is_multi_stop = false;
        delete data.total_stops;
        delete data.stops;
        delete data.route_legs;
        const pickupPrompt = lang === "en"
          ? "📍 *Please enter your starting District and Town/Village* (e.g. Kalutara / Dodangoda)\n💡 You can also share a Google Maps / Apple Maps link or Location Pin."
          : (lang === "ta"
              ? "📍 *நீங்கள் பயணம் தொடங்கும் மாவட்டம் மற்றும் ஊரைக் குறிப்பிடவும்* (எ.கா - களுத்துறை / தொடன்கொட)\n💡 Google Maps / Apple Maps Link அல்லது Location Pin-உம் அனுப்பலாம்."
              : "📍 *ඔබ ගමන ආරම්භ කරන දිස්ත්‍රික්කය සහ ගම සඳහන් කරන්න* (උදා - කළුතර / දොඩන්ගොඩ)\n💡 Google Maps / Apple Maps Link හෝ Location Pin එකක් වුවද එවිය හැක.");
        return {
          replyText: pickupPrompt,
          nextFlow: "CAB_FLOW",
          nextStep: "CAB_PICKUP",
          sessionData: data,
        };
      } else if (isMultiDestinationChoice(trimmed)) {
        data.destination_type = "multiple";
        data.is_multi_stop = true;
        data.stops = [];
        delete data.total_stops;
        delete data.route_legs;
        const pickupPrompt = lang === "en"
          ? "🗺️ *Multi-Stop Trip Selected!*\n\n📍 *Please enter your starting (Pickup) District and Town/Village* (e.g. Urani, Batticaloa)\n💡 You can also share a Google Maps / Apple Maps link or Location Pin."
          : (lang === "ta"
              ? "🗺️ *பல இடங்கள் (Multi-Stop Trip) தேர்ந்தெடுக்கப்பட்டது!*\n\n📍 *நீங்கள் பயணம் தொடங்கும் (Pickup) மாவட்டம் மற்றும் ஊரைக் குறிப்பிடவும்* (எ.கா - Urani, Batticaloa)\n💡 Google Maps / Apple Maps Link அல்லது Location Pin-உம் அனுப்பலாம்."
              : "🗺️ *ස්ථාන කිහිපයකට යන ගමනක් (Multi-Stop Trip) තෝරාගන්නා ලදී!*\n\n📍 *ඔබ ගමන ආරම්භ කරන (Pickup) දිස්ත්‍රික්කය සහ ගම සඳහන් කරන්න* (උදා - කළුතර / දොඩන්ගොඩ)\n💡 Google Maps / Apple Maps Link හෝ Location Pin එකක් වුවද එවිය හැක.");
        return {
          replyText: pickupPrompt,
          nextFlow: "CAB_FLOW",
          nextStep: "CAB_PICKUP",
          sessionData: data,
        };
      } else {
        return await invalidFallback(
          getStepPromptText("CAB_FLOW", "CAB_DESTINATION_CHOICE", lang),
          getDestinationTypePoll(lang)
        );
      }
    }

    case "CAB_STOP_COUNT": {
      const numMatch = trimmed.match(/\d+/);
      const count = numMatch ? parseInt(numMatch[0], 10) : NaN;

      if (count === 1) {
        data.is_multi_stop = false;
        data.destination_type = "single";
        delete data.total_stops;
        delete data.stops;
        const toPrompt = lang === "en"
          ? "📍 *Please enter your destination District and Town/Village* (e.g. Colombo / Maradana)"
          : (lang === "ta"
              ? "📍 *நீங்கள் பயணம் முடிக்கும் மாவட்டம் மற்றும் ஊரைக் குறிப்பிடவும்* (எ.கா - கொழும்பு / மருதானை)"
              : "📍 *ඔබ ගමන අවසන් කරන දිස්ත්‍රික්කය සහ ගම සඳහන් කරන්න* (උදා - කොලඹ / මරදාන)");
        return {
          replyText: toPrompt,
          nextFlow: "CAB_FLOW",
          nextStep: "CAB_DROPOFF",
          sessionData: data,
        };
      }

      if (isNaN(count) || count < 2 || count > 10) {
        const retryMsg = lang === "en"
          ? "⚠️ Please type a valid number of stops between *2* and *10* (e.g., *2*, *3*, or *4*):"
          : (lang === "ta"
              ? "⚠️ தயவுசெய்து *2* முதல் *10* வரை சரியான எண்ணை Type செய்யவும் (எ.கா: *2*, *3*, *4*):"
              : "⚠️ කරුණාකර *2* සිට *10* දක්වා නිවැරදි ස්ථාන ගණන Type කරන්න (උදා: *2*, *3*, *4*):");
        return {
          replyText: retryMsg,
          nextFlow: "CAB_FLOW",
          nextStep: "CAB_STOP_COUNT",
          sessionData: data,
        };
      }

      data.total_stops = count;
      data.stops = [];
      data.current_stop_index = 0;

      const stop1Prompt = lang === "en"
        ? `✅ Great! *${count} stops* noted.\n\n📍 *Please enter Stop 1 of ${count}* (District & Town/Village, or share a Google/Apple Maps link or Location Pin):`
        : (lang === "ta"
            ? `✅ சரி! *${count} இடங்கள்* குறிக்கப்பட்டது.\n\n📍 *1-வது நிறுத்தும் இடத்தை (Stop 1 of ${count}) குறிப்பிடவும்* (மாவட்டம் & ஊர், அல்லது Google/Apple Maps Link / Pin):`
            : `✅ හොඳයි! *ස්ථාන ${count}ක්* සටහන් කරගත්තා.\n\n📍 *පළමු ගමනාන්තය (Stop 1 of ${count}) සඳහන් කරන්න* (දිස්ත්‍රික්කය සහ නගරය/ගම හෝ Maps Link / Pin):`);

      return {
        replyText: stop1Prompt,
        nextFlow: "CAB_FLOW",
        nextStep: "CAB_MULTI_STOP_COLLECT",
        sessionData: data,
      };
    }

    case "CAB_MULTI_STOP_COLLECT": {
      if (!Array.isArray(data.stops)) data.stops = [];
      const totalStops = Number(data.total_stops) || 2;

      // Allow early completion if at least 2 stops have already been entered
      const isDoneCmd =
        lower === "done" || lower === "finish" || lower === "ඉවරයි" || lower === "முடிந்தது";
      if (isDoneCmd && data.stops.length >= 2) {
        data.total_stops = data.stops.length;
        data.dropoff_text = data.stops.map((s: any) => s.text).join(" → ");
        data.dropoff_coords = data.stops[data.stops.length - 1]?.coords || null;

        const routePreview = [data.pickup_text, ...data.stops.map((s: any) => s.text)].join(" → ");
        const tripTypePrompt = lang === "en"
          ? `✅ *Route Confirmed:*\n🗺️ ${routePreview}\n\n🔄 *Are you going One Way only, or returning back to Pickup (Up & Down)?*`
          : (lang === "ta"
              ? `✅ *பயணப் பாதை உறுதி செய்யப்பட்டது:*\n🗺️ ${routePreview}\n\n🔄 *நீங்கள் ஒரு வழி மட்டும் (One Way) செல்கிறீர்களா அல்லது மீண்டும் புறப்பட்ட இடத்திற்கு திரும்புகிறீர்களா (Up & Down)?*`
              : `✅ *ගමන් මාර්ගය සටහන් විය:*\n🗺️ ${routePreview}\n\n🔄 *ඔබ යන්නේ එක් පැත්තකට විතරද? නැත්නම් නැවත ආරම්භක ස්ථානයට එන්නත් බලාපොරොත්තු වෙනවද (Up & Down)?*`);

        return {
          replyText: tripTypePrompt,
          poll: getTripTypePoll(lang),
          sendTextWithPoll: true,
          nextFlow: "CAB_FLOW",
          nextStep: "CAB_TRIP_TYPE",
          sessionData: data,
        };
      }

      if (!trimmed || trimmed.length < 2) {
        return await invalidFallback(getStepPromptText("CAB_FLOW", "CAB_MULTI_STOP_COLLECT", lang));
      }

      let locText = trimmed;
      let locCoords: any = null;
      if (isValidLocationInput(trimmed, rawPayload)) {
        const loc = extractLocation(trimmed, rawPayload);
        locText = loc.text || trimmed;
        locCoords = loc.coords || null;
      }

      // Eagerly resolve & cache coordinates right when stop is entered (prevents timeout/freeze on multi-link trips)
      if (!locCoords) {
        try {
          const resolved = await resolveLocationCoords({ text: locText }, "dropoff");
          if (resolved) {
            locCoords = resolved;
          } else if (locText.includes("http://") || locText.includes("https://")) {
            // Link couldn't be resolved to Sri Lanka coordinates — politely ask for town/district or pin
            const linkErr = lang === "en"
              ? `⚠️ We couldn't read coordinates from that link for *Stop ${data.stops.length + 1}*. Please type the District & Town name (e.g. *Kandy*) or share a WhatsApp Location Pin:`
              : (lang === "ta"
                  ? `⚠️ *Stop ${data.stops.length + 1}* Link-இல் உள்ள இடத்தை அடையாளம் காண முடியவில்லை. தயவுசெய்து மாவட்டம் மற்றும் ஊர் பெயரை (எ.கா: *Kandy*) Type செய்யவும் அல்லது WhatsApp Location Pin அனுப்பவும்:`
                  : `⚠️ *Stop ${data.stops.length + 1}* සඳහා එවූ Link එක හඳුනාගත නොහැකි විය. කරුණාකර නගරය සහ දිස්ත්‍රික්කය Type කරන්න (උදා: *මහනුවර*) හෝ WhatsApp Location Pin එකක් එවන්න:`);
            return {
              replyText: linkErr,
              nextFlow: "CAB_FLOW",
              nextStep: "CAB_MULTI_STOP_COLLECT",
              sessionData: data,
            };
          }
        } catch (err) {
          console.warn("[CAB_MULTI_STOP_COLLECT] Eager resolve notice:", err);
        }
      }

      // Clean display name if raw URL was pasted
      const stopDisplayText = (locText.includes("http://") || locText.includes("https://"))
        ? `Stop ${data.stops.length + 1} (Map Link)`
        : locText;

      // Prevent consecutive duplicate stops (e.g. Galle -> Galle adding a phantom 0.5 km leg)
      const prevPointText = data.stops.length > 0
        ? String(data.stops[data.stops.length - 1]?.text || "")
        : String(data.pickup_text || "");
      const normNew = stopDisplayText.toLowerCase().replace(/\s+/g, " ").trim();
      const normPrev = prevPointText.toLowerCase().replace(/\s+/g, " ").trim();
      if (normNew && normPrev && normNew === normPrev && !locText.includes("http://") && !locText.includes("https://")) {
        const doneHint = data.stops.length >= 2
          ? (lang === "en"
              ? "\n_(Or type *Done* if you have no more stops)_"
              : lang === "ta"
              ? "\n_(மேலும் இடங்கள் இல்லையெனில் *Done* என Type செய்யவும்)_"
              : "\n_(තවත් ස්ථාන නැත්නම් *Done* ලෙස Type කරන්න)_")
          : "";
        const dupMsg = lang === "en"
          ? `⚠️ *${stopDisplayText}* is the same as the previous location. Please enter a different location for *Stop ${data.stops.length + 1}*:${doneHint}`
          : lang === "ta"
          ? `⚠️ *${stopDisplayText}* முந்தைய இடத்தைப் போலவே உள்ளது. *Stop ${data.stops.length + 1}*-க்கு வேறு இடத்தைக் குறிப்பிடவும்:${doneHint}`
          : `⚠️ *${stopDisplayText}* යනු පෙර සඳහන් කළ ස්ථානයම වේ. කරුණාකර *Stop ${data.stops.length + 1}* සඳහා වෙනත් ස්ථානයක් සඳහන් කරන්න:${doneHint}`;
        return {
          replyText: dupMsg,
          nextFlow: "CAB_FLOW",
          nextStep: "CAB_MULTI_STOP_COLLECT",
          sessionData: data,
        };
      }

      data.stops.push({
        text: stopDisplayText,
        raw_input: locText,
        coords: locCoords,
      });
      data.current_stop_index = data.stops.length;

      if (data.stops.length < totalStops) {
        const nextNum = data.stops.length + 1;
        const isFinalNext = nextNum === totalStops;
        const doneHintEn = data.stops.length >= 2 ? "\n_(Or type *Done* if no more stops)_" : "";
        const doneHintSi = data.stops.length >= 2 ? "\n_(තවත් ස්ථාන නැත්නම් *Done* ලෙස Type කරන්න)_" : "";
        const doneHintTa = data.stops.length >= 2 ? "\n_(மேலும் இடங்கள் இல்லையெனில் *Done* என Type செய்யவும்)_" : "";

        const nextPrompt = lang === "en"
          ? `✅ *Stop ${data.stops.length}:* ${stopDisplayText}\n\n📍 *Please enter Stop ${nextNum} of ${totalStops}${isFinalNext ? " (Final Drop)" : ""}:*${doneHintEn}`
          : (lang === "ta"
              ? `✅ *Stop ${data.stops.length}:* ${stopDisplayText}\n\n📍 *${nextNum}-வது இடத்தை (Stop ${nextNum} of ${totalStops}${isFinalNext ? " - இறுதி இடம்" : ""}) குறிப்பிடவும்:*${doneHintTa}`
              : `✅ *Stop ${data.stops.length}:* ${stopDisplayText}\n\n📍 *කරුණාකර Stop ${nextNum} of ${totalStops}${isFinalNext ? " (අවසාන ගමනාන්තය)" : ""} සඳහන් කරන්න:*${doneHintSi}`);

        return {
          replyText: nextPrompt,
          nextFlow: "CAB_FLOW",
          nextStep: "CAB_MULTI_STOP_COLLECT",
          sessionData: data,
        };
      }

      // All stops collected -> show route preview & ask Trip Type (One Way vs Round Trip)
      data.dropoff_text = data.stops.map((s: any) => s.text).join(" → ");
      data.dropoff_coords = data.stops[data.stops.length - 1]?.coords || null;

      const routePreview = [data.pickup_text, ...data.stops.map((s: any) => s.text)].join(" → ");
      const tripTypePrompt = lang === "en"
        ? `✅ *All ${totalStops} stops saved!*\n🗺️ *Route:* ${routePreview}\n\n🔄 *Are you going One Way only, or returning back to Pickup (Up & Down)?*`
        : (lang === "ta"
            ? `✅ *அனைத்து ${totalStops} இடங்களும் சேமிக்கப்பட்டது!*\n🗺️ *பாதை:* ${routePreview}\n\n🔄 *நீங்கள் ஒரு வழி மட்டும் (One Way) செல்கிறீர்களா அல்லது மீண்டும் புறப்பட்ட இடத்திற்கு திரும்புகிறீர்களா (Up & Down)?*`
            : `✅ *ස්ථාන ${totalStops}ම සටහන් විය!*\n🗺️ *ගමන් මාර්ගය:* ${routePreview}\n\n🔄 *ඔබ යන්නේ එක් පැත්තකට විතරද? නැත්නම් නැවත ආරම්භක ස්ථානයට එන්නත් බලාපොරොත්තු වෙනවද (Up & Down)?*`);

      return {
        replyText: tripTypePrompt,
        poll: getTripTypePoll(lang),
        sendTextWithPoll: true,
        nextFlow: "CAB_FLOW",
        nextStep: "CAB_TRIP_TYPE",
        sessionData: data,
      };
    }

    case "CAB_MULTI_DEST_INFO": {
      // User tapped Main Menu poll button or typed any text: return to Main Menu
      return {
        replyText: getStepPromptText("IDLE", "CATEGORY_CHOICE", lang),
        poll: getCategoryPoll(lang),
        sendTextWithPoll: true,
        nextFlow: "IDLE",
        nextStep: "CATEGORY_CHOICE",
        sessionData: { language: lang },
      };
    }

    case "CAB_SCHEDULE_DATE": {
      if (!trimmed || trimmed.length < 2) {
        return await invalidFallback(getStepPromptText("CAB_FLOW", "CAB_SCHEDULE_DATE", lang));
      }

      // Code-based Date Extraction (Uses "/" as separator)
      const dateParsed = extractNaturalDate(trimmed);

      // Strip recognized date part from trimmed text BEFORE checking for time!
      // This prevents dotted dates like "2026.11.26" from falsely matching "11.26" as 11:26 AM!
      let remainingText = trimmed;
      if (dateParsed.isRecognized) {
        remainingText = remainingText.replace(/\b20\d{2}[-/.\s](0?[1-9]|1[0-2])[-/.\s](0?[1-9]|[12]\d|3[01])\b/g, " ");
        remainingText = remainingText.replace(/\b(0?[1-9]|[12]\d|3[01])[-/.\s](0?[1-9]|1[0-2])[-/.\s](20\d{2}|2[5-9]|3\d)\b/g, " ");
        remainingText = remainingText.replace(/\b(0?[1-9]|[12]\d|3[01])[-/.](0?[1-9]|1[0-2])\b/g, " ");
        remainingText = remainingText.replace(/\b(heta|හෙට|tomorrow|tmrw|tomo|anidda|අනිද්දා|ada|අද|today|tonight)\b/gi, " ");
        remainingText = remainingText.trim();
      }

      const timeParsed = remainingText ? extractNaturalTime(remainingText) : { raw: "", formatted: "", isRecognized: false };

      if (dateParsed.isRecognized && timeParsed.isRecognized) {
        data.schedule_date = dateParsed.formatted;
        data.schedule_time_only = timeParsed.formatted;
        data.scheduled_time = `${dateParsed.formatted} at ${timeParsed.formatted}`;
        data.raw_scheduled_time = trimmed;

        if (data.pickup_text && data.dropoff_text && data.total_fare) {
          if (data.booking_type === "schedule") {
            const paxPrompt = lang === "en"
              ? "👥 *How many passengers are traveling?* (e.g. 4, 8, or 12)"
              : (lang === "ta"
                  ? "👥 *எத்தனை பயணிகள் செல்கிறீர்கள்?* (எ.கா: 4, 8, 12)"
                  : "👥 *මගීන් කීදෙනෙක් ගමන් කරනවාද?* (උදා: 4, 8, 12)");
            return {
              replyText: paxPrompt,
              nextFlow: "CAB_FLOW",
              nextStep: "CAB_PAX",
              sessionData: data,
            };
          }
          const summary = getBookingSummaryCard(data, lang, false);
          return {
            replyText: summary,
            poll: getBookingConfirmPoll(lang),
            sendTextWithPoll: true,
            nextFlow: "CAB_FLOW",
            nextStep: "CAB_CONFIRM",
            sessionData: data,
          };
        }

        const confirmPrefix = lang === "en"
          ? `✅ Your ride is scheduled for *${data.scheduled_time}*.\n\n`
          : `✅ ඔබගේ Ride එක *${data.scheduled_time}* වේලාවට Schedule කරන ලදී.\n\n`;

        return {
          replyText: confirmPrefix + getStepPromptText("CAB_FLOW", "CAB_NAME", lang),
          nextFlow: "CAB_FLOW",
          nextStep: "CAB_NAME",
          sessionData: data,
        };
      }

      data.schedule_date = dateParsed.isRecognized ? dateParsed.formatted : trimmed;
      data.raw_schedule_date = trimmed;

      const timePrompt = lang === "en"
        ? `✅ Date: *${data.schedule_date}*\n\n⏰ *What time do you need the vehicle?* (e.g. 9:00 AM, Now):`
        : `✅ දිනය: *${data.schedule_date}*\n\n⏰ *වාහනය අවශ්‍ය කීයටද?* (උදා: උදේ 9:00, 10:30 AM, දැන් / Now):`;

      return {
        replyText: timePrompt,
        nextFlow: "CAB_FLOW",
        nextStep: "CAB_SCHEDULE_TIME",
        sessionData: data,
      };
    }

    case "CAB_SCHEDULE_TIME": {
      if (!trimmed || trimmed.length < 1) {
        return await invalidFallback(getStepPromptText("CAB_FLOW", "CAB_SCHEDULE_TIME", lang));
      }
      const timeParsed = extractNaturalTime(trimmed);
      const datePart = data.schedule_date || "Scheduled Ride";
      data.schedule_time_only = timeParsed.formatted;
      data.scheduled_time = timeParsed.isRecognized
        ? `${datePart} at ${timeParsed.formatted}`
        : `${datePart} at ${trimmed}`;
      data.raw_scheduled_time = trimmed;

      // In New Price-First 11-Step Flow, Pickup/Dropoff/Fare are already calculated -> for Scheduled trips ask Pax / Return Date / AC first!
      if (data.pickup_text && data.dropoff_text && data.total_fare) {
        if (data.booking_type === "schedule") {
          const paxPrompt = lang === "en"
            ? "👥 *How many passengers are traveling?* (e.g. 4, 8, or 12)"
            : (lang === "ta"
                ? "👥 *எத்தனை பயணிகள் செல்கிறீர்கள்?* (எ.கா: 4, 8, 12)"
                : "👥 *මගීන් කීදෙනෙක් ගමන් කරනවාද?* (උදා: 4, 8, 12)");
          return {
            replyText: paxPrompt,
            nextFlow: "CAB_FLOW",
            nextStep: "CAB_PAX",
            sessionData: data,
          };
        }
        const summary = getBookingSummaryCard(data, lang, false);
        return {
          replyText: summary,
          poll: getBookingConfirmPoll(lang),
          sendTextWithPoll: true,
          nextFlow: "CAB_FLOW",
          nextStep: "CAB_CONFIRM",
          sessionData: data,
        };
      }

      const confirmPrefix = lang === "en"
        ? `✅ Your ride is scheduled for *${data.scheduled_time}*.\n\n`
        : `✅ ඔබගේ Ride එක *${data.scheduled_time}* වේලාවට Schedule කරන ලදී.\n\n`;

      return {
        replyText: confirmPrefix + getStepPromptText("CAB_FLOW", "CAB_NAME", lang),
        nextFlow: "CAB_FLOW",
        nextStep: "CAB_NAME",
        sessionData: data,
      };
    }

    case "CAB_PAX": {
      const paxMatch = trimmed.match(/\d+/);
      if (!paxMatch) {
        const errText = lang === "en"
          ? "⚠️ Please enter the number of passengers (e.g. 4):"
          : (lang === "ta"
              ? "⚠️ பயணிகளின் எண்ணிக்கையை Type செய்யவும் (எ.கா: 4):"
              : "⚠️ කරුණාකර මගීන් සංඛ්‍යාව අංකයෙන් ඇතුළත් කරන්න (උදා: 4):");
        return await invalidFallback(errText);
      }
      data.pax = paxMatch[0];

      if (data.trip_type === "round_trip") {
        const retPrompt = lang === "en"
          ? "📅 *What is your return date / number of days?* (e.g. Same Day, 2026/12/28, or 3 Days):"
          : (lang === "ta"
              ? "📅 *திரும்பி வரும் தேதி அல்லது நாட்களின் எண்ணிக்கையைக் குறிப்பிடவும்* (எ.கா: Same Day, 2026/12/28, 3 Days):"
              : "📅 *ආපසු එන දිනය හෝ දින ගණන සඳහන් කරන්න* (උදා: එදිනම / Same Day, 2026/12/28, දින 3):");
        return {
          replyText: retPrompt,
          nextFlow: "CAB_FLOW",
          nextStep: "CAB_RETURN_DATE",
          sessionData: data,
        };
      }

      const acPrompt = lang === "en"
        ? "❄️ *Do you prefer A/C or Non-A/C?* (Reply *1* for A/C, *2* for Non-A/C):"
        : (lang === "ta"
            ? "❄️ *உங்களுக்கு A/C தேவையா அல்லது Non-A/C தேவையா?* (*1* - A/C, *2* - Non-A/C):"
            : "❄️ *ඔබට අවශ්‍ය වාහනය A/C ද, Non-A/C ද?*\n1. A/C\n2. Non-A/C");
      return {
        replyText: acPrompt,
        nextFlow: "CAB_FLOW",
        nextStep: "CAB_AC",
        sessionData: data,
      };
    }

    case "CAB_RETURN_DATE": {
      if (!trimmed) {
        return await invalidFallback(lang === "en" ? "Please enter your return date or number of days:" : "ආපසු එන දිනය හෝ දින ගණන සඳහන් කරන්න:");
      }
      const parsedRet = extractNaturalDate(trimmed);
      data.return_date = parsedRet.isRecognized ? parsedRet.formatted : trimmed;
      if (parsedRet.isRecognized) {
        data.scheduled_end_date = parsedRet.formatted;
      }
      const acPrompt = lang === "en"
        ? "❄️ *Do you prefer A/C or Non-A/C?* (Reply *1* for A/C, *2* for Non-A/C):"
        : (lang === "ta"
            ? "❄️ *உங்களுக்கு A/C தேவையா அல்லது Non-A/C தேவையா?* (*1* - A/C, *2* - Non-A/C):"
            : "❄️ *ඔබට අවශ්‍ය වාහනය A/C ද, Non-A/C ද?*\n1. A/C\n2. Non-A/C");
      return {
        replyText: acPrompt,
        nextFlow: "CAB_FLOW",
        nextStep: "CAB_AC",
        sessionData: data,
      };
    }

    case "CAB_AC": {
      const low = trimmed.toLowerCase();
      if (low === "2" || low.includes("non") || low.includes("නැත") || low.includes("no")) {
        data.is_ac = false;
        data.is_non_ac = true;
      } else {
        data.is_ac = true;
        data.is_non_ac = false;
      }
      const summary = getBookingSummaryCard(data, lang, false);
      return {
        replyText: summary,
        poll: getBookingConfirmPoll(lang),
        sendTextWithPoll: true,
        nextFlow: "CAB_FLOW",
        nextStep: "CAB_CONFIRM",
        sessionData: data,
      };
    }

    case "CAB_NAME": {
      if (!trimmed || trimmed.length < 2) {
        return await invalidFallback(getStepPromptText("CAB_FLOW", "CAB_NAME", lang));
      }
      data.customer_name = trimmed;
      const phonePrompt = lang === "en"
        ? "Please enter a contact phone number where we can reach you for the trip:"
        : "ගමන සම්බන්ධයෙන් ඔබව ඇමතීමට හැකි දුරකතන අංකය සඳහන් කරන්න:";
      return {
        replyText: phonePrompt,
        nextFlow: "CAB_FLOW",
        nextStep: "CAB_PHONE",
        sessionData: data,
      };
    }

    case "CAB_PHONE": {
      let digits = trimmed.replace(/\D/g, "");
      if (digits.length < 9) {
        const phoneErr = lang === "en"
          ? "⚠️ Please enter a valid contact phone number (e.g. 0771234567):"
          : "⚠️ කරුණාකර නිවැරදි දුරකථන අංකයක් ඇතුළත් කරන්න (උදා: 0771234567):";
        return await invalidFallback(phoneErr);
      }
      if (digits.startsWith("0") && digits.length === 10) {
        digits = "94" + digits.slice(1);
      } else if (digits.length === 9 && digits.startsWith("7")) {
        digits = "94" + digits;
      }
      data.customer_phone = digits;
      data.customer_whatsapp = phoneNumber;

      // In New Price-First Flow, ask Date next!
      if (data.pickup_text && data.dropoff_text && data.total_fare) {
        const datePrompt = lang === "en"
          ? "📅 *When do you need the vehicle?* (e.g. Today, Tomorrow, 2026/12/25):"
          : "📅 *ඔබට වාහනය අවශ්‍ය කවදාද?* (උදා: අද, හෙට, 2026/12/25):";
        return {
          replyText: datePrompt,
          nextFlow: "CAB_FLOW",
          nextStep: "CAB_SCHEDULE_DATE",
          sessionData: data,
        };
      }

      const bookingType = data.booking_type || "now";
      return {
        replyText: getStepPromptText("CAB_FLOW", "CAB_VEHICLE", lang),
        poll: getVehiclePoll(lang, false, bookingType, pricingSettings),
        nextFlow: "CAB_FLOW",
        nextStep: "CAB_VEHICLE",
        sessionData: data,
      };
    }

    case "CAB_VEHICLE": {
      const bookingType = data.booking_type || "now";
      const isRideNow = bookingType === "now";

      // Guard against late/duplicate Trip Type poll votes (e.g. "2. යාමට සහ ඒමට (Up & Down)")
      // so leading digits "1." or "2." NEVER falsely match a vehicle!
      const isTripTypePollVote =
        lower.includes("one-way") ||
        lower.includes("one way") ||
        lower.includes("up & down") ||
        lower.includes("round trip") ||
        lower.includes("යාමට") ||
        lower.includes("පමණක්") ||
        lower.includes("පමණයි");

      if (isTripTypePollVote) {
        const requestedTripType: "one_way" | "round_trip" =
          lower.includes("up & down") || lower.includes("round") || lower.includes("ඒමට") || lower.includes("දෙපැත්ත")
            ? "round_trip"
            : "one_way";
        data.trip_type = requestedTripType;
        return {
          replyText: lang === "en" ? "Please select your preferred vehicle:" : "කරුණාකර ඔබට පහසු වාහනය තෝරාගන්න:",
          poll: getVehiclePoll(lang, false, bookingType, pricingSettings),
          sendTextWithPoll: true,
          nextFlow: "CAB_FLOW",
          nextStep: "CAB_VEHICLE",
          sessionData: data,
        };
      }

      // Match vehicle from the appropriate tier (Short Trip vs Long Trip)
      const vehicleKey = normalizeVehicleKey(trimmed, bookingType, pricingSettings);

      if (!vehicleKey) {
        return await invalidFallback(
          lang === "en" ? "Please select your preferred vehicle:" : "කරුණාකර ඔබට පහසු වාහනය තෝරාගන්න:",
          getVehiclePoll(lang, false, bookingType, pricingSettings)
        );
      }

      const isRideNowVehicle =
        vehicleKey === "motorbike" ||
        vehicleKey === "three_wheeler" ||
        Boolean(pricingSettings[vehicleKey]?.is_ride_now);

      // Keep Short Trip & Long Trip strictly separated per client requirement
      if (isRideNow && !isRideNowVehicle) {
        const rideNowErr = lang === "en"
          ? "⚠️ For Short Distance Trip, only Motorbike or Three-wheeler can be selected. For Car/Van/Lorry/Bus, please go to Main Menu and select Long Distance Trip."
          : "⚠️ ලග ගමනක් සඳහා Motorbike හෝ Three-wheeler පමණක් තෝරාගත හැක. Car / Van සඳහා මුල් මෙනුවෙන් දුර ගමනක් තෝරන්න.";
        return await invalidFallback(
          rideNowErr,
          getVehiclePoll(lang, false, "now", pricingSettings)
        );
      }

      if (!isRideNow && isRideNowVehicle) {
        const scheduleErr = lang === "en"
          ? "⚠️ For Long Distance Trip, please select Car, Van, Lorry, Bus or available vehicles. For Bike/Three-wheel, please choose Short Distance Trip."
          : "⚠️ දුර ගමනක් සඳහා Car, Van, Lorry හෝ Bus වැනි වාහනයක් තෝරාගත හැක. Bike / Three-wheel සඳහා ලග ගමනක් තෝරන්න.";
        return await invalidFallback(
          scheduleErr,
          getVehiclePoll(lang, false, "schedule", pricingSettings)
        );
      }

      data.vehicle_key = vehicleKey;

      const distKm = data.distance_km || 10;
      const distText = data.distance_text || "10.0 km";
      const tripType = data.trip_type || "one_way";

      // Check if this category has specific models configured
      const availableModels: VehicleModel[] = pricingSettings[vehicleKey]?.models || [];
      if (availableModels.length > 0) {
        const directModelMatch = availableModels.find((m) =>
          lower.includes(m.name.toLowerCase()) || m.name.toLowerCase().includes(lower)
        );
        if (directModelMatch && !lower.includes("car") && !/^\s*\d+\s*$/.test(trimmed)) {
          data.vehicle_model = directModelMatch;
          data.vehicle_name = `${getVehicleDisplayName(vehicleKey, pricingSettings)} (${directModelMatch.name}${directModelMatch.description ? ` - ${directModelMatch.description}` : ""})`;
        } else {
          // Calculate price for each model to show in prompt
          const skipRtMult = Boolean(data.is_multi_stop);
          const modelPriceLines = availableModels.map((m, idx) => {
            const mf = calculateFare(distKm, distText, vehicleKey, tripType, pricingSettings, m, skipRtMult);
            const mExtra = computeExtraKmRate(mf.totalFare, distKm, tripType, mf.perKmRate);
            return `${idx + 1}. *${m.name}* – Rs. ${Math.round(mf.totalFare).toLocaleString("en-US")} (Extra per KM - Rs. ${mExtra})`;
          }).join("\n");

          const modelPoll = getVehicleModelPoll(vehicleKey, availableModels, lang, pricingSettings);
          const promptText = lang === "en"
            ? `🚘 *${getVehicleDisplayName(vehicleKey, pricingSettings)} Models & Prices:*\n${modelPriceLines}\n\nPlease choose your preferred model:`
            : `🚘 *${getVehicleDisplayName(vehicleKey, pricingSettings)} මාදිලි සහ මිල ගණන්:*\n${modelPriceLines}\n\nකරුණාකර ඔබ කැමති මාදිලිය තෝරන්න:`;

          return {
            replyText: promptText,
            poll: modelPoll,
            sendTextWithPoll: true,
            nextFlow: "CAB_FLOW",
            nextStep: "CAB_MODEL",
            sessionData: data,
          };
        }
      } else {
        data.vehicle_name = getVehicleDisplayName(vehicleKey, pricingSettings);
      }

      // Calculate Fare for selected vehicle & ask 06. Customer Confirmation (Price Interest)
      const fareResult: FareCalculationResult = calculateFare(
        distKm,
        distText,
        vehicleKey,
        tripType,
        pricingSettings,
        data.vehicle_model,
        Boolean(data.is_multi_stop)
      );
      data.distance_km = fareResult.distanceKm;
      data.distance_text = fareResult.distanceText;
      data.base_price = fareResult.basePrice;
      data.per_km_rate = fareResult.perKmRate;
      data.coverage_km = fareResult.coverageKm;
      data.gross_fare = fareResult.grossFare;
      data.discount_amount = fareResult.discountAmount;
      data.total_fare = fareResult.totalFare;

      const extraKmRate = computeExtraKmRate(fareResult.totalFare, distKm, tripType, fareResult.perKmRate);
      const quoteNotice = lang === "en"
        ? "\n\n💡 *Note:* Through this, you can get a rough idea of your trip fare. Our team will send you the exact fare via WhatsApp based on your trip distance, including special discounts."
        : (lang === "ta"
            ? "\n\n💡 *குறிப்பு:* இதன் மூலம் உங்கள் பயணக் கட்டணம் குறித்து ஒரு தோராயமான மதிப்பீட்டைப் பெற முடியும். உங்கள் பயண தூரத்திற்கேற்ப சிறப்புத் தள்ளுபடிகளுடன் கூடிய சரியான கட்டணத்தை எங்கள் குழு WhatsApp மூலம் அனுப்பி வைக்கும்."
            : "\n\n💡 *සටහන:* ඔබට මෙමඟින් ඔබගේ ගමන් ගාස්තු පිළිබඳව දළ අදහසක් ලබාගත හැක. අපගේ කණ්ඩායම විසින් නිවැරදි ගමන් ගාස්තුව ඔබගේ ගමනට ඇති දුර අනුව විශේෂ වට්ටම්ද ඇතුළුව WhatsApp මගින් එවනු ඇත.");
      if (data.price_interest_confirmed) {
        const proceedNameMsg = lang === "en"
          ? `🚗 *Selected:* ${data.vehicle_name}\n💰 *Estimated Fare:* Rs. ${Math.round(fareResult.totalFare).toLocaleString("en-US")}\n➕ *Extra per KM:* Rs. ${extraKmRate}${quoteNotice}\n\nGreat! Let's prepare your trip. 😊\nPlease enter your name to set up the booking:`
          : `🚗 *තෝරාගත් වාහනය:* ${data.vehicle_name}\n💰 *ඇස්තමේන්තුගත ගාස්තුව:* Rs. ${Math.round(fareResult.totalFare).toLocaleString("en-US")}\n➕ *Extra per KM:* Rs. ${extraKmRate}${quoteNotice}\n\nහරි, අපි ඔබේ ගමන සූදානම් කරමු. 😊\nBooking එක සකස් කිරීම සඳහා ඔබගේ නම සඳහන් කරන්න:`;
        return {
          replyText: proceedNameMsg,
          nextFlow: "CAB_FLOW",
          nextStep: "CAB_NAME",
          sessionData: data,
        };
      }

      const interestPrompt = lang === "en"
        ? `🚗 *Selected:* ${data.vehicle_name}\n💰 *Estimated Fare:* Rs. ${Math.round(fareResult.totalFare).toLocaleString("en-US")}\n➕ *Extra per KM:* Rs. ${extraKmRate}${quoteNotice}\n\nWould you like to book a vehicle at these prices?`
        : `🚗 *තෝරාගත් වාහනය:* ${data.vehicle_name}\n💰 *ඇස්තමේන්තුගත ගාස්තුව:* Rs. ${Math.round(fareResult.totalFare).toLocaleString("en-US")}\n➕ *Extra per KM:* Rs. ${extraKmRate}${quoteNotice}\n\nමේ මිල ගණන් අනුව ඔබ වාහනයක් වෙන්කරවා ගැනීමට කැමතිද?`;

      return {
        replyText: interestPrompt,
        poll: getPriceInterestPoll(lang),
        sendTextWithPoll: true,
        nextFlow: "CAB_FLOW",
        nextStep: "CAB_PRICE_INTEREST",
        sessionData: data,
      };
    }

    case "CAB_MODEL": {
      const vehicleKey = data.vehicle_key || "car";
      const availableModels: VehicleModel[] = pricingSettings[vehicleKey]?.models || [];

      // 0a. Guard against late/duplicate Trip Type poll votes
      if (
        lower.includes("one-way") ||
        lower.includes("one way") ||
        lower.includes("up & down") ||
        lower.includes("round trip") ||
        lower.includes("යාමට") ||
        lower.includes("පමණක්") ||
        lower.includes("පමණයි")
      ) {
        return {
          replyText: lang === "en" ? "Please choose one of the models listed below:" : "කරුණාකර ඔබ කැමති මාදිලිය තෝරන්න:",
          poll: getVehicleModelPoll(vehicleKey, availableModels, lang, pricingSettings),
          sendTextWithPoll: true,
          nextFlow: "CAB_FLOW",
          nextStep: "CAB_MODEL",
          sessionData: data,
        };
      }

      // 0b. If user tapped a DIFFERENT Vehicle Category from the earlier Vehicle Poll (e.g. "3. Van 🚐" while on Car models)
      const explicitCategorySwitch =
        /\b(van|bus|lorry|truck|motorbike|three[\s-]?wheeler)\b/i.test(lower) ||
        lower.includes("වෑන්") ||
        lower.includes("බස්") ||
        lower.includes("ලොරි");
      if (explicitCategorySwitch && !availableModels.some((m) => lower.includes(m.name.toLowerCase()))) {
        const bookingType = data.booking_type || "schedule";
        const switchedKey = normalizeVehicleKey(trimmed, bookingType, pricingSettings);
        if (switchedKey && switchedKey !== vehicleKey) {
          data.vehicle_key = switchedKey;
          delete data.vehicle_model;
          const switchedModels: VehicleModel[] = pricingSettings[switchedKey]?.models || [];
          const distKm = data.distance_km || 10;
          const distText = data.distance_text || "10.0 km";
          const tripType = data.trip_type || "one_way";

          if (switchedModels.length > 0) {
            const skipRtMult = Boolean(data.is_multi_stop);
            const modelPriceLines = switchedModels.map((m, idx) => {
              const mf = calculateFare(distKm, distText, switchedKey, tripType, pricingSettings, m, skipRtMult);
              const mExtra = computeExtraKmRate(mf.totalFare, distKm, tripType, mf.perKmRate);
              return `${idx + 1}. *${m.name}* – Rs. ${Math.round(mf.totalFare).toLocaleString("en-US")} (Extra per KM - Rs. ${mExtra})`;
            }).join("\n");

            const modelPoll = getVehicleModelPoll(switchedKey, switchedModels, lang, pricingSettings);
            const promptText = lang === "en"
              ? `🚘 *${getVehicleDisplayName(switchedKey, pricingSettings)} Models & Prices:*\n${modelPriceLines}\n\nPlease choose your preferred model:`
              : `🚘 *${getVehicleDisplayName(switchedKey, pricingSettings)} මාදිලි සහ මිල ගණන්:*\n${modelPriceLines}\n\nකරුණාකර ඔබ කැමති මාදිලිය තෝරන්න:`;

            return {
              replyText: promptText,
              poll: modelPoll,
              sendTextWithPoll: true,
              nextFlow: "CAB_FLOW",
              nextStep: "CAB_MODEL",
              sessionData: data,
            };
          } else {
            data.vehicle_name = getVehicleDisplayName(switchedKey, pricingSettings);
            const fareResult: FareCalculationResult = calculateFare(distKm, distText, switchedKey, tripType, pricingSettings, undefined, Boolean(data.is_multi_stop));
            data.distance_km = fareResult.distanceKm;
            data.distance_text = fareResult.distanceText;
            data.base_price = fareResult.basePrice;
            data.per_km_rate = fareResult.perKmRate;
            data.coverage_km = fareResult.coverageKm;
            data.gross_fare = fareResult.grossFare;
            data.discount_amount = fareResult.discountAmount;
            data.total_fare = fareResult.totalFare;

            const extraKmRate = computeExtraKmRate(fareResult.totalFare, distKm, tripType, fareResult.perKmRate);
            const quoteNoticeModel = lang === "en"
              ? "\n\n💡 *Note:* Through this, you can get a rough idea of your trip fare. Our team will send you the exact fare via WhatsApp based on your trip distance, including special discounts."
              : (lang === "ta"
                  ? "\n\n💡 *குறிப்பு:* இதன் மூலம் உங்கள் பயணக் கட்டணம் குறித்து ஒரு தோராயமான மதிப்பீட்டைப் பெற முடியும். உங்கள் பயண தூரத்திற்கேற்ப சிறப்புத் தள்ளுபடிகளுடன் கூடிய சரியான கட்டணத்தை எங்கள் குழு WhatsApp மூலம் அனுப்பி வைக்கும்."
                  : "\n\n💡 *සටහන:* ඔබට මෙමඟින් ඔබගේ ගමන් ගාස්තු පිළිබඳව දළ අදහසක් ලබාගත හැක. අපගේ කණ්ඩායම විසින් නිවැරදි ගමන් ගාස්තුව ඔබගේ ගමනට ඇති දුර අනුව විශේෂ වට්ටම්ද ඇතුළුව WhatsApp මගින් එවනු ඇත.");
            if (data.price_interest_confirmed) {
              const proceedNameMsg = lang === "en"
                ? `🚗 *Selected:* ${data.vehicle_name}\n💰 *Estimated Fare:* Rs. ${Math.round(fareResult.totalFare).toLocaleString("en-US")}\n➕ *Extra per KM:* Rs. ${extraKmRate}${quoteNoticeModel}\n\nGreat! Let's prepare your trip. 😊\nPlease enter your name to set up the booking:`
                : `🚗 *තෝරාගත් වාහනය:* ${data.vehicle_name}\n💰 *ඇස්තමේන්තුගත ගාස්තුව:* Rs. ${Math.round(fareResult.totalFare).toLocaleString("en-US")}\n➕ *Extra per KM:* Rs. ${extraKmRate}${quoteNoticeModel}\n\nහරි, අපි ඔබේ ගමන සූදානම් කරමු. 😊\nBooking එක සකස් කිරීම සඳහා ඔබගේ නම සඳහන් කරන්න:`;
              return {
                replyText: proceedNameMsg,
                nextFlow: "CAB_FLOW",
                nextStep: "CAB_NAME",
                sessionData: data,
              };
            }

            const interestPrompt = lang === "en"
              ? `🚗 *Selected:* ${data.vehicle_name}\n💰 *Estimated Fare:* Rs. ${Math.round(fareResult.totalFare).toLocaleString("en-US")}\n➕ *Extra per KM:* Rs. ${extraKmRate}${quoteNoticeModel}\n\nWould you like to book a vehicle at these prices?`
              : `🚗 *තෝරාගත් වාහනය:* ${data.vehicle_name}\n💰 *ඇස්තමේන්තුගත ගාස්තුව:* Rs. ${Math.round(fareResult.totalFare).toLocaleString("en-US")}\n➕ *Extra per KM:* Rs. ${extraKmRate}${quoteNoticeModel}\n\nමේ මිල ගණන් අනුව ඔබ වාහනයක් වෙන්කරවා ගැනීමට කැමතිද?`;

            return {
              replyText: interestPrompt,
              poll: getPriceInterestPoll(lang),
              sendTextWithPoll: true,
              nextFlow: "CAB_FLOW",
              nextStep: "CAB_PRICE_INTEREST",
              sessionData: data,
            };
          }
        }
      }

      let matchedModel: VehicleModel | null = null;

      // 1. Try matching menu digit prefix (e.g. "1", "1.", "1)")
      const numMatch = trimmed.match(/^(\d+)(?:\.|\)|\s|$)/);
      if (numMatch) {
        const idx = parseInt(numMatch[1], 10) - 1;
        if (idx >= 0 && idx < availableModels.length) {
          matchedModel = availableModels[idx];
        }
      }

      // 2. Try matching by model name (e.g. "Alto", "Wagon R", "Prius", "Sedan", "SUV")
      if (!matchedModel) {
        const lowerInput = trimmed.toLowerCase();
        matchedModel = availableModels.find((m) =>
          lowerInput.includes(m.name.toLowerCase()) ||
          m.name.toLowerCase().includes(lowerInput)
        ) || null;
      }

      if (!matchedModel) {
        return await invalidFallback(
          lang === "en"
            ? "⚠️ Please choose one of the models listed below:"
            : "⚠️ කරුණාකර පහත දැක්වෙන මාදිලි වලින් එකක් තෝරන්න:",
          getVehicleModelPoll(vehicleKey, availableModels, lang, pricingSettings)
        );
      }

      data.vehicle_model = matchedModel;
      data.vehicle_name = `${getVehicleDisplayName(vehicleKey, pricingSettings)} (${matchedModel.name}${matchedModel.description ? ` - ${matchedModel.description}` : ""})`;

      const distKm = data.distance_km || 10;
      const distText = data.distance_text || "10.0 km";
      const tripType = data.trip_type || "one_way";

      const fareResult: FareCalculationResult = calculateFare(
        distKm,
        distText,
        vehicleKey,
        tripType,
        pricingSettings,
        matchedModel,
        Boolean(data.is_multi_stop)
      );
      data.distance_km = fareResult.distanceKm;
      data.distance_text = fareResult.distanceText;
      data.base_price = fareResult.basePrice;
      data.per_km_rate = fareResult.perKmRate;
      data.coverage_km = fareResult.coverageKm;
      data.gross_fare = fareResult.grossFare;
      data.discount_amount = fareResult.discountAmount;
      data.total_fare = fareResult.totalFare;

      const extraKmRate = computeExtraKmRate(fareResult.totalFare, distKm, tripType, fareResult.perKmRate);
      const quoteNotice = lang === "en"
        ? "\n\n💡 *Note:* Through this, you can get a rough idea of your trip fare. Our team will send you the exact fare via WhatsApp based on your trip distance, including special discounts."
        : (lang === "ta"
            ? "\n\n💡 *குறிப்பு:* இதன் மூலம் உங்கள் பயணக் கட்டணம் குறித்து ஒரு தோராயமான மதிப்பீட்டைப் பெற முடியும். உங்கள் பயண தூரத்திற்கேற்ப சிறப்புத் தள்ளுபடிகளுடன் கூடிய சரியான கட்டணத்தை எங்கள் குழு WhatsApp மூலம் அனுப்பி வைக்கும்."
            : "\n\n💡 *සටහන:* ඔබට මෙමඟින් ඔබගේ ගමන් ගාස්තු පිළිබඳව දළ අදහසක් ලබාගත හැක. අපගේ කණ්ඩායම විසින් නිවැරදි ගමන් ගාස්තුව ඔබගේ ගමනට ඇති දුර අනුව විශේෂ වට්ටම්ද ඇතුළුව WhatsApp මගින් එවනු ඇත.");
      if (data.price_interest_confirmed) {
        const proceedNameMsg = lang === "en"
          ? `🚗 *Selected:* ${data.vehicle_name}\n💰 *Estimated Fare:* Rs. ${Math.round(fareResult.totalFare).toLocaleString("en-US")}\n➕ *Extra per KM:* Rs. ${extraKmRate}${quoteNotice}\n\nGreat! Let's prepare your trip. 😊\nPlease enter your name to set up the booking:`
          : `🚗 *තෝරාගත් වාහනය:* ${data.vehicle_name}\n💰 *ඇස්තමේන්තුගත ගාස්තුව:* Rs. ${Math.round(fareResult.totalFare).toLocaleString("en-US")}\n➕ *Extra per KM:* Rs. ${extraKmRate}${quoteNotice}\n\nහරි, අපි ඔබේ ගමන සූදානම් කරමු. 😊\nBooking එක සකස් කිරීම සඳහා ඔබගේ නම සඳහන් කරන්න:`;
        return {
          replyText: proceedNameMsg,
          nextFlow: "CAB_FLOW",
          nextStep: "CAB_NAME",
          sessionData: data,
        };
      }

      const interestPrompt = lang === "en"
        ? `🚗 *Selected:* ${data.vehicle_name}\n💰 *Estimated Fare:* Rs. ${Math.round(fareResult.totalFare).toLocaleString("en-US")}\n➕ *Extra per KM:* Rs. ${extraKmRate}${quoteNotice}\n\nWould you like to book a vehicle at these prices?`
        : `🚗 *තෝරාගත් වාහනය:* ${data.vehicle_name}\n💰 *ඇස්තමේන්තුගත ගාස්තුව:* Rs. ${Math.round(fareResult.totalFare).toLocaleString("en-US")}\n➕ *Extra per KM:* Rs. ${extraKmRate}${quoteNotice}\n\nමේ මිල ගණන් අනුව ඔබ වාහනයක් වෙන්කරවා ගැනීමට කැමතිද?`;

      return {
        replyText: interestPrompt,
        poll: getPriceInterestPoll(lang),
        sendTextWithPoll: true,
        nextFlow: "CAB_FLOW",
        nextStep: "CAB_PRICE_INTEREST",
        sessionData: data,
      };
    }

    case "CAB_PRICE_INTEREST": {
      const isNo =
        isNegativeInput(trimmed) ||
        trimmed === "2" ||
        lower.startsWith("2.") ||
        lower.includes("නැහැ") ||
        lower.includes("මිල බැලුව") ||
        lower.includes("just checking");

      if (isNo) {
        const thankMsg = lang === "en"
          ? "🙏 Thank you! Feel free to check prices or book with Ceylon Central Cabs anytime. Have a great day! 🚕"
          : "🙏 ස්තූතියි! නැවත ඕනෑම වේලාවක මිල ගණන් බලාගැනීමට හෝ වාහනයක් වෙන්කරවා ගැනීමට අපව සම්බන්ධ කරගන්න. සුභ දවසක්! 🚕";
        return {
          replyText: thankMsg,
          sendTextWithPoll: false,
          nextFlow: "IDLE",
          nextStep: "CATEGORY_CHOICE",
          sessionData: { language: lang },
        };
      }

      const isYes =
        isAffirmativeInput(trimmed) ||
        trimmed === "1" ||
        lower.startsWith("1.") ||
        lower.includes("ඔව්") ||
        lower.includes("වෙන්කරවා") ||
        lower.includes("book");

      if (isYes) {
        data.price_interest_confirmed = true;

        // New flow: if customer hasn't selected a vehicle yet, show Vehicle Selection Poll next
        if (!data.vehicle_key) {
          const bookingType = data.booking_type || "schedule";
          const selectVehMsg = lang === "en"
            ? "Great! 😊 Please select your preferred vehicle:"
            : lang === "ta"
            ? "சரி! 😊 உங்களுக்கு விருப்பமான வாகனத்தைத் தேர்ந்தெடுக்கவும்:"
            : "හරි! 😊 කරුණාකර ඔබට පහසු වාහනය තෝරාගන්න:";
          return {
            replyText: selectVehMsg,
            poll: getVehiclePoll(lang, false, bookingType === "now" ? "now" : "schedule", pricingSettings),
            sendTextWithPoll: true,
            nextFlow: "CAB_FLOW",
            nextStep: "CAB_VEHICLE",
            sessionData: data,
          };
        }

        // Backward compatibility: if vehicle was already selected in an older in-flight session, ask Name next
        const namePrompt = lang === "en"
          ? "Great! Let's prepare your trip. 😊\nPlease enter your name to set up the booking:"
          : "හරි, අපි ඔබේ ගමන සූදානම් කරමු. 😊\nBooking එක සකස් කිරීම සඳහා ඔබගේ නම සඳහන් කරන්න:";
        return {
          replyText: namePrompt,
          nextFlow: "CAB_FLOW",
          nextStep: "CAB_NAME",
          sessionData: data,
        };
      }

      return await invalidFallback(
        lang === "en" ? "Would you like to book a vehicle at these prices?" : "මේ මිල ගණන් අනුව ඔබ වාහනයක් වෙන්කරවා ගැනීමට කැමතිද?",
        getPriceInterestPoll(lang)
      );
    }

    case "CAB_DISTRICT_VILLAGE": {
      data.district_village = trimmed;
      data.pickup_text = trimmed;
      data.district = trimmed;
      return {
        replyText: getStepPromptText("CAB_FLOW", "CAB_DROPOFF", lang),
        nextFlow: "CAB_FLOW",
        nextStep: "CAB_DROPOFF",
        sessionData: data,
      };
    }

    case "CAB_PICKUP": {
      // Natural location input: accepts plain town names (e.g. Kandy), full route (e.g. Kandy to Colombo), or GPS pins/links
      if (!trimmed || trimmed.length < 2) {
        return await invalidFallback(getStepPromptText("CAB_FLOW", "CAB_PICKUP", lang));
      }

      const hasUrl = trimmed.includes("http://") || trimmed.includes("https://");

      // Only split single-message routes for Single Drop trips AND never when a URL is present (prevents splitting "Dropped pin - https://...")
      if (!data.is_multi_stop && !hasUrl) {
        const lowerText = trimmed.toLowerCase();
        let routeSplit: string[] | null = null;
        if (lowerText.includes(" to ")) {
          routeSplit = trimmed.split(/ to /i);
        } else if (lowerText.includes(" -> ")) {
          routeSplit = trimmed.split(/ -> /);
        } else if (lowerText.includes(" - ")) {
          routeSplit = trimmed.split(/ - /);
        } else if (lowerText.includes(" සිට ")) {
          routeSplit = trimmed.split(/ සිට /);
        } else if (lowerText.includes(" දක්වා ")) {
          routeSplit = trimmed.split(/ දක්වා /);
        } else if (lowerText.includes(" லிருந்து ")) {
          routeSplit = trimmed.split(/ லிருந்து /);
        } else if (lowerText.includes(" இருந்து ")) {
          routeSplit = trimmed.split(/ இருந்து /);
        }

        if (routeSplit && routeSplit.length >= 2 && routeSplit[0].trim() && routeSplit[1].trim()) {
          data.pickup_text = routeSplit[0].trim();
          data.dropoff_text = routeSplit[1].trim();

          return {
            replyText: getStepPromptText("CAB_FLOW", "CAB_TRIP_TYPE", lang),
            poll: getTripTypePoll(lang),
            sendTextWithPoll: true,
            nextFlow: "CAB_FLOW",
            nextStep: "CAB_TRIP_TYPE",
            sessionData: data,
          };
        }
      }

      let locText = trimmed;
      let locCoords: any = null;
      if (isValidLocationInput(trimmed, rawPayload)) {
        const loc = extractLocation(trimmed, rawPayload);
        locText = loc.text || trimmed;
        locCoords = loc.coords;
      }

      // Eagerly resolve & cache pickup coords for Multi-Stop (and Maps URLs) so multi-link routes never freeze
      if (!locCoords && (data.is_multi_stop || hasUrl)) {
        try {
          const resolved = await resolveLocationCoords({ text: locText }, "pickup");
          if (resolved) {
            locCoords = resolved;
          } else if (hasUrl) {
            const linkErr = lang === "en"
              ? "⚠️ We couldn't read coordinates from that map link. Please type your starting District & Town/Village (e.g. *Urani, Batticaloa*) or share a WhatsApp Location Pin:"
              : (lang === "ta"
                  ? "⚠️ அந்த Map Link-இல் உள்ள இடத்தை அடையாளம் காண முடியவில்லை. தயவுசெய்து புறப்படும் மாவட்டம் மற்றும் ஊர் பெயரை (எ.கா: *Urani, Batticaloa*) Type செய்யவும் அல்லது WhatsApp Location Pin அனுப்பவும்:"
                  : "⚠️ එවූ Map Link එක හඳුනාගත නොහැකි විය. කරුණාකර ආරම්භක දිස්ත්‍රික්කය සහ නගරය Type කරන්න (උදා: *කළුතර / දොඩන්ගොඩ*) හෝ WhatsApp Location Pin එකක් එවන්න:");
            return {
              replyText: linkErr,
              nextFlow: "CAB_FLOW",
              nextStep: "CAB_PICKUP",
              sessionData: data,
            };
          }
        } catch (err) {
          console.warn("[CAB_PICKUP] Eager resolve notice:", err);
        }
      }

      data.pickup_text = hasUrl ? "Pickup (Map Link)" : locText;
      data.pickup_raw_input = locText;
      data.pickup_coords = locCoords;

      // Multi-Stop Trip -> ask straight number of stops (2-10)
      if (data.is_multi_stop) {
        return {
          replyText: getStepPromptText("CAB_FLOW", "CAB_STOP_COUNT", lang),
          nextFlow: "CAB_FLOW",
          nextStep: "CAB_STOP_COUNT",
          sessionData: data,
        };
      }

      const toPrompt = lang === "en"
        ? "📍 *Please enter your destination District and Town/Village* (e.g. Colombo / Maradana)"
        : (lang === "ta"
            ? "📍 *நீங்கள் பயணம் முடிக்கும் மாவட்டம் மற்றும் ஊரைக் குறிப்பிடவும்* (எ.கா - கொழும்பு / மருதானை)"
            : "📍 *ඔබ ගමන අවසන් කරන දිස්ත්‍රික්කය සහ ගම සඳහන් කරන්න* (උදා - කොලඹ / මරදාන)");

      return {
        replyText: toPrompt,
        nextFlow: "CAB_FLOW",
        nextStep: "CAB_DROPOFF",
        sessionData: data,
      };
    }

    case "CAB_DROPOFF": {
      if (!trimmed || trimmed.length < 2) {
        return await invalidFallback(getStepPromptText("CAB_FLOW", "CAB_DROPOFF", lang));
      }

      let locText = trimmed;
      let locCoords: any = null;
      const hasUrl = trimmed.includes("http://") || trimmed.includes("https://");
      if (isValidLocationInput(trimmed, rawPayload)) {
        const loc = extractLocation(trimmed, rawPayload);
        locText = loc.text || trimmed;
        locCoords = loc.coords;
      }

      if (!locCoords && hasUrl) {
        try {
          const resolved = await resolveLocationCoords({ text: locText }, "dropoff");
          if (resolved) {
            locCoords = resolved;
          } else {
            const linkErr = lang === "en"
              ? "⚠️ We couldn't read coordinates from that map link. Please type your destination District & Town/Village (e.g. *Colombo / Maradana*) or share a WhatsApp Location Pin:"
              : (lang === "ta"
                  ? "⚠️ அந்த Map Link-இல் உள்ள இடத்தை அடையாளம் காண முடியவில்லை. தயவுசெய்து செல்ல வேண்டிய மாவட்டம் மற்றும் ஊர் பெயரை Type செய்யவும் அல்லது WhatsApp Location Pin அனுப்பவும்:"
                  : "⚠️ එවූ Map Link එක හඳුනාගත නොහැකි විය. කරුණාකර ගමනාන්ත දිස්ත්‍රික්කය සහ නගරය Type කරන්න (උදා: *කොළඹ / මරදාන*) හෝ WhatsApp Location Pin එකක් එවන්න:");
            return {
              replyText: linkErr,
              nextFlow: "CAB_FLOW",
              nextStep: "CAB_DROPOFF",
              sessionData: data,
            };
          }
        } catch (err) {
          console.warn("[CAB_DROPOFF] Eager resolve notice:", err);
        }
      }

      data.dropoff_text = hasUrl ? "Drop-off (Map Link)" : locText;
      data.dropoff_raw_input = locText;
      data.dropoff_coords = locCoords;

      const tripTypePrompt = lang === "en"
        ? "🔄 *Are you going One Way only, or returning too (Up & Down)?*"
        : "🔄 *ඔබ යන්නේ එක් පැත්තකට විතරද? නැත්නම් නැවත එන්නත් බලාපොරොත්තු වෙනවද?*";

      return {
        replyText: tripTypePrompt,
        poll: getTripTypePoll(lang),
        sendTextWithPoll: true,
        nextFlow: "CAB_FLOW",
        nextStep: "CAB_TRIP_TYPE",
        sessionData: data,
      };
    }

    case "CAB_TRIP_TYPE": {
      let tripType: "one_way" | "round_trip" | null = null;
      if (
        trimmed === "1" ||
        lower.startsWith("1.") ||
        lower.startsWith("1 ") ||
        lower.includes("one-way") ||
        lower.includes("one way") ||
        lower.includes("single") ||
        lower.includes("යාමට පමණ") ||
        lower.includes("පමණක්") ||
        lower.includes("පමණයි") ||
        lower.includes("එක් පැත්ත")
      ) {
        tripType = "one_way";
      } else if (
        trimmed === "2" ||
        lower.startsWith("2.") ||
        lower.startsWith("2 ") ||
        lower.includes("round") ||
        lower.includes("up & down") ||
        lower.includes("two") ||
        lower.includes("යාමට සහ ඒමට") ||
        lower.includes("ඒමට") ||
        lower.includes("දෙපැත්ත")
      ) {
        tripType = "round_trip";
      }

      if (!tripType) {
        return await invalidFallback(
          getStepPromptText("CAB_FLOW", "CAB_TRIP_TYPE", lang),
          getTripTypePoll(lang)
        );
      }

      data.trip_type = tripType;

      // Distance Calculation: Multi-Stop Chained Routing vs Single-Leg Routing
      let distanceKm = 10;
      let distanceText = "10.0 km";
      const isMultiStop = Boolean(data.is_multi_stop && Array.isArray(data.stops) && data.stops.length >= 2);
      let legBreakdownBlock = "";

      if (isMultiStop) {
        try {
          const waypoints: LocationInput[] = [
            { text: data.pickup_text, coords: data.pickup_coords },
            ...data.stops.map((s: any) => ({
              text: s.text,
              coords: s.coords || undefined,
            })),
          ];
          const includeReturn = tripType === "round_trip";
          const multiResult = await getMultiStopRoutingDistance(waypoints, includeReturn);

          if (multiResult && multiResult.totalDistanceKm > 0 && multiResult.legs.length > 0) {
            distanceKm = multiResult.totalDistanceKm;
            distanceText = `${multiResult.totalDistanceKm} km`;
            data.route_legs = multiResult.legs;
            data.one_way_distance_km = multiResult.oneWayDistanceKm;
            data.return_leg = multiResult.returnLeg;
            // Cache any freshly resolved coords back to pickup/stops
            if (multiResult.resolvedCoords[0]) data.pickup_coords = multiResult.resolvedCoords[0];
            data.stops = data.stops.map((s: any, i: number) => ({
              ...s,
              coords: multiResult.resolvedCoords[i + 1] || s.coords || null,
            }));

            const legLines = multiResult.legs.map((leg, i) => {
              if (leg.isReturnLeg) {
                return `↩️ *Return:* ${leg.from} → ${leg.to} (*${leg.distanceKm} km*)`;
              }
              return `${i + 1}. ${leg.from} → ${leg.to} (*${leg.distanceKm} km*)`;
            }).join("\n");

            const routeHeader = lang === "en"
              ? "🗺️ *Multi-Stop Route Breakdown:*"
              : (lang === "ta"
                  ? "🗺️ *பல-நிறுத்த தூர விபரம்:*"
                  : "🗺️ *බහු-නැවතුම් ගමන් දුර විස්තරය:*");
            legBreakdownBlock = `\n${routeHeader}\n${legLines}\n`;
          } else {
            distanceKm = 10;
            distanceText = "10 KM (Approx)";
          }
        } catch (err) {
          console.warn("Multi-stop distance calculation notice:", err);
          distanceKm = 10;
          distanceText = "10 KM (Approx)";
        }
      } else {
        try {
          const pickupLoc: LocationInput = { text: data.pickup_text, coords: data.pickup_coords };
          const dropoffLoc: LocationInput = { text: data.dropoff_text, coords: data.dropoff_coords };
          if (!data.pickup_coords) {
            const resolvedPickup = await resolveLocationCoords(pickupLoc, "pickup");
            if (resolvedPickup) {
              data.pickup_coords = resolvedPickup;
              pickupLoc.coords = resolvedPickup;
            }
          }
          if (!data.dropoff_coords) {
            const resolvedDropoff = await resolveLocationCoords(dropoffLoc, "dropoff");
            if (resolvedDropoff) {
              data.dropoff_coords = resolvedDropoff;
              dropoffLoc.coords = resolvedDropoff;
            }
          }
          const distResult = await getGoogleMapsDistance(pickupLoc, dropoffLoc);
          if (distResult && distResult.distanceKm > 0) {
            distanceKm = distResult.distanceKm;
            distanceText = distResult.distanceText;
          } else {
            distanceKm = 10;
            distanceText = "10 KM (Approx)";
          }
        } catch (err) {
          console.warn("Distance Matrix calculation notice:", err);
          distanceKm = 10;
          distanceText = "10 KM (Approx)";
        }
      }

      data.distance_km = distanceKm;
      data.distance_text = distanceText;

      // 05. Price Display: Strictly separate Short Trip (Bike/3-Wheel) vs Long Trip (Car/Van/Lorry/Bus)
      const isRideNow = (data.booking_type || "now") === "now";
      const allConfigKeys = Object.keys(pricingSettings || {}).filter(
        (k) => !k.startsWith("_") && !pricingSettings[k]?.is_delivery && !k.toLowerCase().includes("delivery")
      );

      let displayKeys: string[];
      if (isRideNow) {
        const filtered = allConfigKeys.filter(
          (k) => k === "motorbike" || k === "three_wheeler" || Boolean(pricingSettings[k]?.is_ride_now)
        );
        displayKeys = filtered.length > 0 ? filtered : ["motorbike", "three_wheeler"];
      } else {
        const filtered = allConfigKeys.filter(
          (k) => k !== "motorbike" && k !== "three_wheeler" && !pricingSettings[k]?.is_ride_now
        );
        displayKeys = filtered.length > 0 ? filtered : ["car", "van", "lorry", "bus"];
      }

      const priceLines = displayKeys.map((k, idx) => {
        const vConfig = pricingSettings[k];
        const label = vConfig?.label || (
          k === "motorbike" ? "Motorbike" :
            k === "three_wheeler" ? "Three-Wheel" :
              k === "car" ? "Car" :
                k === "van" ? "Van" :
                  k === "lorry" ? "Lorry" :
                    k === "bus" ? "Bus" : k
        );
        const icon = vConfig?.icon || (
          k === "motorbike" ? "🏍️" :
            k === "three_wheeler" ? "🛺" :
              k === "car" ? "🚗" :
                k === "van" ? "🚐" :
                  k === "lorry" ? "🚚" :
                    k === "bus" ? "🚌" : "🚙"
        );
        const f = calculateFare(distanceKm, distanceText, k, tripType, pricingSettings, undefined, isMultiStop);
        const extraKm = computeExtraKmRate(f.totalFare, distanceKm, tripType, f.perKmRate);
        return `${idx + 1}. ${icon} *${label}* – Rs. ${Math.round(f.totalFare).toLocaleString("en-US")} _(Extra per KM - Rs. ${extraKm})_`;
      }).join("\n");

      const tripLabel = tripType === "round_trip"
        ? (lang === "en" ? "Up & Down (Round Trip)" : (lang === "ta" ? "போய் வர (Up & Down)" : "යාමට සහ ඒමට (Up & Down)"))
        : (lang === "en" ? "One Way" : (lang === "ta" ? "ஒரு வழி (One Way)" : "යාමට පමණක් (One Way)"));

      // Clear any stale vehicle choice before asking Price Interest
      delete data.vehicle_key;
      delete data.vehicle_model;
      data.price_interest_confirmed = false;

      const priceDisplayMsg = lang === "en"
        ? `😊 *Here are the estimated prices for your trip.*${legBreakdownBlock}\n🛣️ *Total Distance:* ${distanceText} (${tripLabel})\n━━━━━━━━━━━━━━━━━━━━\n${priceLines}\n━━━━━━━━━━━━━━━━━━━━\n💡 *Note:* Through this, you can get a rough idea of your trip fare. Our team will send you the exact fare via WhatsApp based on your trip distance, including special discounts.\n\nWould you like to book a vehicle at these prices?`
        : (lang === "ta"
            ? `😊 *உங்கள் பயணத்திற்கான மதிப்பிடப்பட்ட கட்டண விபரங்கள்.*${legBreakdownBlock}\n🛣️ *மொத்த தூரம்:* ${distanceText} (${tripLabel})\n━━━━━━━━━━━━━━━━━━━━\n${priceLines}\n━━━━━━━━━━━━━━━━━━━━\n💡 *குறிப்பு:* இதன் மூலம் உங்கள் பயணக் கட்டணம் குறித்து ஒரு தோராயமான மதிப்பீட்டைப் பெற முடியும். உங்கள் பயண தூரத்திற்கேற்ப சிறப்புத் தள்ளுபடிகளுடன் கூடிய சரியான கட்டணத்தை எங்கள் குழு WhatsApp மூலம் அனுப்பி வைக்கும்.\n\nஇந்தக் கட்டணங்களின் அடிப்படையில் வாகனம் முன்பதிவு செய்ய விரும்புகிறீர்களா?`
            : `😊 *මෙන්න ඔබේ ගමනට ඇස්තමේන්තුගත මිල ගණන්.*${legBreakdownBlock}\n🛣️ *මුළු දුර:* ${distanceText} (${tripLabel})\n━━━━━━━━━━━━━━━━━━━━\n${priceLines}\n━━━━━━━━━━━━━━━━━━━━\n💡 *සටහන:* ඔබට මෙමඟින් ඔබගේ ගමන් ගාස්තු පිළිබඳව දළ අදහසක් ලබාගත හැක. අපගේ කණ්ඩායම විසින් නිවැරදි ගමන් ගාස්තුව ඔබගේ ගමනට ඇති දුර අනුව විශේෂ වට්ටම්ද ඇතුළුව WhatsApp මගින් එවනු ඇත.\n\nමේ මිල ගණන් අනුව ඔබ වාහනයක් වෙන්කරවා ගැනීමට කැමතිද?`);

      return {
        replyText: priceDisplayMsg,
        poll: getPriceInterestPoll(lang),
        sendTextWithPoll: true,
        nextFlow: "CAB_FLOW",
        nextStep: "CAB_PRICE_INTEREST",
        sessionData: data,
      };
    }

    case "CAB_CONFIRM": {
      // 1. Check if user tapped a trip type poll option at confirmation step (e.g. changed mind or async vote)
      const lowerInput = trimmed.toLowerCase();
      const isOneWayChoice =
        lowerInput.includes("one-way") ||
        lowerInput.includes("one way") ||
        lowerInput.includes("එක් පැත්ත") ||
        lowerInput.includes("යාමට පමණක්") ||
        (trimmed === "1" && data.trip_type === "round_trip" && !isAffirmativeInput(trimmed));
      const isRoundTripChoice =
        lowerInput.includes("round trip") ||
        lowerInput.includes("up & down") ||
        lowerInput.includes("දෙපැත්ත") ||
        lowerInput.includes("යාමට සහ ඒමට") ||
        (trimmed === "2" && data.trip_type === "one_way" && !isNegativeInput(trimmed));

      if (isOneWayChoice || isRoundTripChoice) {
        const newTripType = isOneWayChoice ? "one_way" : "round_trip";
        console.log(`[CAB_CONFIRM] Trip type selection at confirmation: current=${data.trip_type}, requested=${newTripType} for ${phoneNumber}`);

        if (data.trip_type !== newTripType) {
          data.trip_type = newTripType;

          const isMultiStop = Boolean(data.is_multi_stop && Array.isArray(data.stops) && data.stops.length >= 2);
          let baseDistKm = data.distance_km || 10;
          let baseDistText = data.distance_text || "10.0 km";

          if (isMultiStop) {
            const waypoints: LocationInput[] = [
              { text: data.pickup_text, coords: data.pickup_coords },
              ...data.stops.map((s: any) => ({ text: s.text, coords: s.coords || undefined })),
            ];
            const multiRes = await getMultiStopRoutingDistance(waypoints, newTripType === "round_trip");
            if (multiRes && multiRes.totalDistanceKm > 0) {
              baseDistKm = multiRes.totalDistanceKm;
              baseDistText = multiRes.distanceText;
              data.route_legs = multiRes.legs;
              data.one_way_distance_km = multiRes.oneWayDistanceKm;
              data.return_leg = multiRes.returnLeg;
            }
          }

          // Recalculate Fare with new trip type
          const fareResult: FareCalculationResult = calculateFare(
            baseDistKm,
            baseDistText,
            data.vehicle_key || "car",
            newTripType,
            pricingSettings,
            data.vehicle_model,
            isMultiStop
          );

          data.distance_km = fareResult.distanceKm;
          data.distance_text = fareResult.distanceText;
          data.base_price = fareResult.basePrice;
          data.per_km_rate = fareResult.perKmRate;
          data.coverage_km = fareResult.coverageKm;
          data.gross_fare = fareResult.grossFare;
          data.discount_amount = fareResult.discountAmount;
          data.total_fare = fareResult.totalFare;
        }

        const summary = getBookingSummaryCard(data, lang, false);
        return {
          replyText: summary,
          poll: getBookingConfirmPoll(lang),
          sendTextWithPoll: true,
          nextFlow: "CAB_FLOW",
          nextStep: "CAB_CONFIRM",
          sessionData: data,
        };
      }

      if (isAffirmativeInput(trimmed)) {
        if (data.order_code) {
          console.warn(`[CAB_CONFIRM] Order ${data.order_code} already created for this session, returning existing confirmation.`);
          return {
            replyText: getBookingSuccessMessage(data.order_code, lang),
            sendTextWithPoll: false,
            nextFlow: "IDLE",
            nextStep: "BOOKING_COMPLETED",
            sessionData: { language: lang, last_order_code: data.order_code },
          };
        }

        const isRideNow = data.booking_type === "now";
        const orderCategory = isRideNow ? "transport_short" : "transport";
        const orderCode = await generateOrderCode(supabase, userId, orderCategory);
        data.order_code = orderCode;

        // Immediately update session in DB so any concurrent incoming message sees BOOKING_COMPLETED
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

        // 1. Save order in central_cab.orders
        await saveOrderToDatabase(supabase, userId, "transport", data);

        // 2. Alert Admin & Broadcast to Driver Groups via Queue & Cron (non-blocking)
        runInBackground(
          broadcastBooking(
            supabaseUrl,
            supabaseServiceKey,
            sessionApiKey,
            orderCode,
            "Transport",
            data,
            systemSettings,
            userId
          )
        );

        return {
          replyText: getBookingSuccessMessage(orderCode, lang),
          sendTextWithPoll: false,
          nextFlow: "IDLE",
          nextStep: "BOOKING_COMPLETED",
          sessionData: { language: lang, last_order_code: orderCode },
        };
      } else if (isNegativeInput(trimmed)) {
        const cancelMsg = lang === "en" ? "❌ Booking cancelled.\n\n" : "❌ Booking එක Cancel කරන ලදී.\n\n";
        return {
          replyText: cancelMsg + getStepPromptText("IDLE", "CATEGORY_CHOICE", lang),
          poll: getCategoryPoll(lang),
          nextFlow: "IDLE",
          nextStep: "CATEGORY_CHOICE",
          sessionData: { language: lang },
        };
      } else if (isHomeOrResetInput(trimmed, "CAB_CONFIRM")) {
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
          getStepPromptText("CAB_FLOW", "CAB_CONFIRM", lang),
          getBookingConfirmPoll(lang)
        );
      }
    }

    default: {
      return {
        replyText: getStepPromptText("CAB_FLOW", "CAB_NAME", lang),
        nextFlow: "CAB_FLOW",
        nextStep: "CAB_NAME",
        sessionData: data,
      };
    }
  }
}

export function extractLocation(
  text: string,
  rawPayload: any
): { text: string; coords?: { lat: number; lng: number } } {
  const locDetails = rawPayload?.locationDetails;
  if (locDetails && locDetails.latitude && locDetails.longitude) {
    const lat = Number(locDetails.latitude);
    const lng = Number(locDetails.longitude);
    const name = locDetails.name || locDetails.address || "";
    const cleanText = name ? `${name} (${lat.toFixed(4)}, ${lng.toFixed(4)})` : `Pin Location (${lat.toFixed(4)}, ${lng.toFixed(4)})`;
    return { text: cleanText, coords: { lat, lng } };
  }

  const cleanText = (text || "").trim();
  const urlMatch = cleanText.match(/https?:\/\/(?:maps\.google\.com|goo\.gl|maps\.app\.goo\.gl|www\.google\.com\/maps|google\.com\/maps|maps\.apple\.com|apple\.com\/maps|g\.co\/)[^\s]+/i);
  if (urlMatch) {
    return { text: cleanText };
  }

  const coordMatch = cleanText.match(/([-+]?\d{1,2}\.\d+)\s*,\s*([-+]?\d{1,3}\.\d+)/);
  if (coordMatch) {
    const lat = parseFloat(coordMatch[1]);
    const lng = parseFloat(coordMatch[2]);
    return { text: `GPS: ${lat.toFixed(4)}, ${lng.toFixed(4)}`, coords: { lat, lng } };
  }

  return { text: cleanText };
}

export async function generateOrderCode(
  supabase?: any,
  userId?: string,
  category = "transport"
): Promise<string> {
  const cat = (category || "").toLowerCase();
  let prefix = "Hir";
  if (cat.includes("rider") || cat.includes("delr")) {
    prefix = "Delr";
  } else if (cat.includes("delivery")) {
    prefix = "Del";
  } else if (cat.includes("rent")) {
    prefix = "Rnt";
  } else if (cat.includes("driver")) {
    prefix = "Drv";
  } else if (cat.includes("short") || cat.includes("now") || cat.includes("hirs")) {
    prefix = "Hirs";
  }

  if (supabase) {
    try {
      // Isolate prefixes with space so Hir does not match Hirs, and Del does not match Delr
      // Note: .ilike in Postgres is case-insensitive, matching both 'Hir 001' and legacy 'HIR 001'
      const { data, error } = await supabase
        .schema("central_cab")
        .from("orders")
        .select("order_code")
        .ilike("order_code", `${prefix} %`)
        .order("created_at", { ascending: false })
        .limit(50);

      if (!error && Array.isArray(data)) {
        let maxNum = 0;
        for (const row of data) {
          const match = String(row.order_code || "").match(/\d+/);
          if (match) {
            const val = parseInt(match[0], 10);
            if (!isNaN(val) && val > maxNum) {
              maxNum = val;
            }
          }
        }
        const nextNum = maxNum + 1;
        const padded = String(nextNum).padStart(3, "0");
        return `${prefix} ${padded}`;
      }
    } catch (err) {
      console.error("[generateOrderCode] Error fetching order sequence:", err);
    }
  }

  return `${prefix} 001`;
}

export function formatLKR(val?: number): string {
  if (typeof val !== "number") return "LKR 0";
  return `LKR ${val.toLocaleString("en-LK", { minimumFractionDigits: 0, maximumFractionDigits: 0 })}`;
}

export async function saveOrderToDatabase(
  supabase: any,
  userId: string,
  serviceType: string,
  data: any
) {
  try {
    const pickupDisplay = formatLocationDisplay(data.pickup_text || data.pickup_address, data.pickup_coords);
    const dropoffDisplay = formatLocationDisplay(data.dropoff_text || data.dropoff_address, data.dropoff_coords);

    const { error } = await supabase
      .schema("central_cab")
      .from("orders")
      .insert({
        order_code: data.order_code,
        user_id: userId,
        service_type: serviceType,
        booking_type: data.booking_type || "now",
        scheduled_time: data.scheduled_time || null,
        special_instructions: data.route_summary
          ? `[Route: ${data.route_summary}]`
          : (data.booking_type === "schedule" && data.scheduled_time ? `[Scheduled: ${data.scheduled_time}]` : null),
        customer_name: data.customer_name || "Customer",
        customer_phone: data.customer_phone || "",
        whatsapp_phone: data.customer_whatsapp || data.customer_phone || "",
        district: data.district || data.district_village || null,
        vehicle_type: data.vehicle_name || data.driver_vehicle_type || data.vehicle_key || "Car",
        pickup_address: pickupDisplay,
        dropoff_address: dropoffDisplay,
        pickup_coords: data.pickup_coords || null,
        dropoff_coords: data.dropoff_coords || null,
        trip_type: data.trip_type || (serviceType === "delivery" ? "one_way" : "one_way"),
        distance_km: data.distance_km || 0,
        base_price: data.base_price || 0,
        per_km_rate: data.per_km_rate || 0,
        coverage_km: data.coverage_km || 0,
        discount_percentage: data.discount_percentage || 0,
        total_fare: data.total_fare || 0,
        total_amount: data.total_fare || 0,
        delivery_items: data.delivery_items || null,
        status: "pending",
        custom_fields: {
          raw_data: data,
          language: data.language || "si",
          created_via: "whatsapp_bot",
          district_village: data.district_village || data.district || null,
          is_multi_stop: Boolean(data.is_multi_stop),
          stops: Array.isArray(data.stops) ? data.stops : [],
          route_legs: Array.isArray(data.route_legs) ? data.route_legs : [],
          one_way_distance_km: data.one_way_distance_km ?? null,
          return_leg: data.return_leg ?? null,
          pax: data.pax || null,
          is_ac: data.is_ac !== undefined ? Boolean(data.is_ac) : undefined,
          is_non_ac: data.is_non_ac !== undefined ? Boolean(data.is_non_ac) : undefined,
          scheduled_start_date: data.schedule_date || null,
          scheduled_end_date: data.scheduled_end_date || data.return_date || null,
          scheduled_clock_time: data.schedule_time_only || null,
        },
      });

    if (error) {
      console.error("[saveOrderToDatabase] Error inserting order:", error);
      if (error.code === "23505") {
        const retryCode = await generateOrderCode(supabase, userId, serviceType);
        console.log(`[saveOrderToDatabase] Retrying with fresh code: ${retryCode}`);
        data.order_code = retryCode;
        const { error: retryErr } = await supabase
          .schema("central_cab")
          .from("orders")
          .insert({
            order_code: retryCode,
            user_id: userId,
            service_type: serviceType,
            booking_type: data.booking_type || "now",
            scheduled_time: data.scheduled_time || null,
            special_instructions: data.booking_type === "schedule" && data.scheduled_time
              ? `[Scheduled: ${data.scheduled_time}]`
              : null,
            customer_name: data.customer_name || "Customer",
            customer_phone: data.customer_phone || "",
            whatsapp_phone: data.customer_whatsapp || data.customer_phone || "",
            district: data.district || data.district_village || null,
            vehicle_type: data.vehicle_name || data.vehicle_key || "Car",
            pickup_address: pickupDisplay,
            dropoff_address: dropoffDisplay,
            pickup_coords: data.pickup_coords || null,
            dropoff_coords: data.dropoff_coords || null,
            trip_type: data.trip_type || (serviceType === "delivery" ? "one_way" : "one_way"),
            distance_km: data.distance_km || 0,
            base_price: data.base_price || 0,
            per_km_rate: data.per_km_rate || 0,
            coverage_km: data.coverage_km || 0,
            discount_percentage: data.discount_percentage || 0,
            total_fare: data.total_fare || 0,
            total_amount: data.total_fare || 0,
            delivery_items: data.delivery_items || null,
            status: "pending",
            custom_fields: {
              raw_data: data,
              language: data.language || "si",
              created_via: "whatsapp_bot",
              district_village: data.district_village || data.district || null,
            },
          });
        if (retryErr) {
          console.error("[saveOrderToDatabase] Retry insert failed:", retryErr);
        } else {
          console.log(`[saveOrderToDatabase] ✅ Successfully saved order on retry: ${retryCode}`);
        }
      }
    } else {
      console.log(`[saveOrderToDatabase] ✅ Successfully saved order ${data.order_code}`);
    }
  } catch (err) {
    console.error("[saveOrderToDatabase] Exception:", err);
  }
}

export function runInBackground(task: Promise<any>) {
  try {
    const rt = (globalThis as any).EdgeRuntime;
    if (rt && typeof rt.waitUntil === "function") {
      rt.waitUntil(task);
      return;
    }
  } catch (err) {
    console.warn("[runInBackground] EdgeRuntime.waitUntil error:", err);
  }
  task.catch((err) => console.error("[runInBackground] Background task failed:", err));
}

export async function broadcastBooking(
  supabaseUrl: string,
  supabaseServiceKey: string,
  sessionApiKey: string,
  orderCode: string,
  category: string,
  data: any,
  systemSettings: CabSystemSettings,
  userId?: string
) {
  try {
    // Zero-Tolerance Live Testing Safety Guard:
    // If order is a test order, dummy number, or created by automated test suite, NEVER dispatch real WhatsApp alert to Admin or Groups
    const custPhone = String(data.customer_phone || "").replace(/\D/g, "");
    const custWa = String(data.customer_whatsapp || "").replace(/\D/g, "");
    const isTestOrder =
      data.customer_name === "Test User" ||
      data.customer_name === "Test Rider" ||
      data.is_test_booking === true ||
      orderCode.includes("991") ||
      orderCode.includes("992") ||
      custPhone.includes("770000000") ||
      custPhone.includes("771234567") ||
      custPhone.includes("779998877") ||
      custWa.includes("770000000") ||
      custWa.includes("771234567") ||
      custWa.includes("779998877");

    if (isTestOrder) {
      console.log(`[broadcastBooking] 🛡️ Test order detected (${orderCode}, customer: ${data.customer_name}). Suppressing live WhatsApp broadcast.`);
      return;
    }
    const pickupDisplay = formatLocationDisplay(data.pickup_text, data.pickup_coords);
    const dropoffDisplay = formatLocationDisplay(data.dropoff_text, data.dropoff_coords);

    const contactLine = data.customer_whatsapp && data.customer_whatsapp !== data.customer_phone
      ? `📱 *WhatsApp:* ${data.customer_whatsapp}\n📞 *Call Contact:* ${data.customer_phone}`
      : `📱 *Contact:* ${data.customer_phone || data.customer_whatsapp}`;

    const isDelivery = category.toLowerCase() === "delivery";
    const isRent = category.toLowerCase().includes("rent") || orderCode.startsWith("RNT") || orderCode.startsWith("Rnt");
    const isDriverHire = category.toLowerCase().includes("driver") || orderCode.toLowerCase().startsWith("drv") || orderCode.toLowerCase().startsWith("dh") || data.service_type === "driver_hire";
    const isRideNow = data.booking_type === "now" || orderCode.startsWith("HIRS") || orderCode.startsWith("Hirs");
    const isScheduled = data.booking_type === "schedule" && data.scheduled_time;
    const timingHeader = isScheduled ? `📅 *ගමන් දිනය/වේලාව:* ${data.scheduled_time} (දුර ගමනක්)\n` : (isRent || isDriverHire ? "" : `⚡ *ක්ෂණික ගමනක් (ලග ගමනක්)*\n`);

    const districtText = data.district_village || data.district || "";
    const districtGroupLine = districtText ? `🏘️ *දිස්ත්‍රික්කය සහ නගරය:* ${districtText}\n` : "";
    const districtAdminLine = districtText ? `🏘️ *District & Village:* ${districtText}\n` : "";

    // Group broadcast text (Sinhala text for service groups)
    // Customer phone numbers are NEVER sent to driver/rider groups. Admin contact numbers are displayed instead.
    let groupBroadcastText = "";
    if (isRent) {
      const rentLocationText = data.rent_location || data.pickup_text || "N/A";
      const rentDisplay = formatLocationDisplay(rentLocationText, data.pickup_coords);
      const rentAdminPhone = (systemSettings?.rent_admin_number || systemSettings?.admin_whatsapp_number || "").trim() || "Admin Office";
      groupBroadcastText = `🚗 *නව Rent a Car ඉල්ලීමක්: ${orderCode}*\n━━━━━━━━━━━━━━━━━━━━\n👤 *පාරිභෝගිකයා:* ${data.customer_name || "Customer"}\n🚗 *වාහන වර්ගය:* ${data.rent_vehicle_category || "Car"}\n🚘 *අවශ්‍ය මොඩලය:* ${data.rent_model || "Any Model"}\n⏱️ *කාල සීමාව:* ${data.rent_duration || "1 Day"}\n${districtGroupLine}📍 *ස්ථානය (Location):*\n${rentDisplay}\n━━━━━━━━━━━━━━━━━━━━\n📞 *කාර්යාල දුරකථන:* ${rentAdminPhone}\n📌 මෙම කුලී සේවාව සඳහා 10% ක කොමිස් මුදලක් අදාළ වේ.`;
    } else if (isDriverHire) {
      const driverAdminPhone = (systemSettings?.driver_hire_admin_number || systemSettings?.admin_whatsapp_number || "").trim() || "Admin Office";
      groupBroadcastText = `👨‍✈️ *නව Driver / Rider Hire ඉල්ලීමක්: ${orderCode}*\n━━━━━━━━━━━━━━━━━━━━\n👤 *පාරිභෝගිකයා:* ${data.customer_name || "Customer"}\n🚗 *අවශ්‍ය රියදුරු වර්ගය:* ${data.driver_vehicle_type || data.vehicle_name || "Driver"}\n📅 *දිනය සහ කාලය:* ${data.driver_date_duration || "N/A"}\n🛣️ *ගමන් මාර්ගය:* ${data.route_summary || data.route || pickupDisplay}\n📍 *ආරම්භක ස්ථානය (Pickup):*\n${pickupDisplay}\n🏁 *ගමනාන්තය (Drop-off):*\n${dropoffDisplay}\n${districtGroupLine}━━━━━━━━━━━━━━━━━━━━\n📞 *කාර්යාල දුරකථන:* ${driverAdminPhone}\n📌 මෙම සේවාව සඳහා කොමිස් මුදලක් අදාළ වේ.`;
    } else if (isDelivery) {
      const dropoffLoc = data.delivery_location || data.dropoff_address || data.dropoff_text || "Customer Location";
      const dropoffDisplay = formatLocationDisplay(dropoffLoc, data.dropoff_coords);
      const deliveryAdminPhone = (systemSettings?.delivery_admin_number || systemSettings?.admin_whatsapp_number || "").trim() || "Admin Office";
      groupBroadcastText = `📦 *නව Delivery ඇණවුමක්: ${orderCode}*\n━━━━━━━━━━━━━━━━━━━━\n📂 *වර්ගය (Category):* ${data.delivery_category || "සාමාන්‍ය භාණ්ඩ"}\n📝 *අවශ්‍ය භාණ්ඩ:* ${data.delivery_products || data.delivery_items || "Package"}\n${districtGroupLine}📍 *භාණ්ඩ භාරදිය යුතු ස්ථානය (Delivery Location):*\n${dropoffDisplay}\n🌐 *වෙබ් අඩවිය:* www.centralonline.lk\n━━━━━━━━━━━━━━━━━━━━\n📞 *කාර්යාල දුරකථන:* ${deliveryAdminPhone}\n⚡ කරුණාකර ඇණවුම පරීක්ෂා කර Shop Pickup Location එක ලබා දෙන්න.`;
    } else if (isRideNow) {
      const riderAdminPhone = (systemSettings?.delivery_rider_admin_number || systemSettings?.delivery_admin_number || systemSettings?.admin_whatsapp_number || "").trim() || "Admin Office";
      groupBroadcastText = `🛵 *නව කෙටි ගමනක් (Short Trip - Ride Now): ${orderCode}*\n━━━━━━━━━━━━━━━━━━━━\n👤 *පාරිභෝගිකයා:* ${data.customer_name}\n🛵 *වාහනය:* ${data.vehicle_name}\n${districtGroupLine}📍 *ආරම්භක ස්ථානය (Pickup):*\n${pickupDisplay}\n🏁 *ගමනාන්තය (Drop-off):*\n${dropoffDisplay}\n🔄 *ගමන් වර්ගය:* එක් පැත්තක් (One-Way)\n🛣️ *දුර:* ${data.distance_text}\n💰 *ඇස්තමේන්තුගත ගාස්තුව:* ${formatLKR(data.total_fare)}\n━━━━━━━━━━━━━━━━━━━━\n📞 *කාර්යාල දුරකථන:* ${riderAdminPhone}\n⚡ ළඟම සිටින Rider මහතා මෙම කෙටි ගමන භාරගන්න!`;
    } else {
      // Group broadcast for Transport / Hire / Cab: Contact number is the Service Admin's number (NOT customer phone)
      const transportAdminPhone = (!isRideNow && systemSettings?.hire_admin_number
        ? systemSettings.hire_admin_number
        : (systemSettings?.admin_whatsapp_number || systemSettings?.hire_admin_number || "")
      ).trim() || "Admin Office";
      const groupContactLine = `📞 *කාර්යාල දුරකථන:* ${transportAdminPhone}`;

      const isMultiStopOrder = Boolean(data.is_multi_stop && Array.isArray(data.route_legs) && data.route_legs.length > 0);
      const multiStopGroupBlock = isMultiStopOrder
        ? `📍 *ආරම්භක ස්ථානය (Pickup):* ${data.pickup_text || pickupDisplay}\n🗺️ *බහු-නැවතුම් මාර්ගය (${(data.stops || []).length} Stops):*\n${data.route_legs.map((l: any, i: number) => (l.isReturnLeg || l.is_return_leg) ? `   ↩️ Return: ${l.from} → ${l.to} (${l.distanceKm ?? l.distance_km} km)` : `   ${i + 1}. ${l.from} → ${l.to} (${l.distanceKm ?? l.distance_km} km)`).join("\n")}`
        : `📍 *ආරම්භක ස්ථානය (Pickup):*\n${pickupDisplay}\n🏁 *ගමනාන්තය (Drop-off):*\n${dropoffDisplay}`;

      groupBroadcastText = `🚖 *නව ප්‍රවාහන වෙන්කිරීමක්: ${orderCode}*\n━━━━━━━━━━━━━━━━━━━━\n${timingHeader}👤 *පාරිභෝගිකයා:* ${data.customer_name}\n🚗 *වාහනය:* ${data.vehicle_name}\n${districtGroupLine}${multiStopGroupBlock}\n🔄 *ගමන් වර්ගය:* ${data.trip_type === "round_trip" ? "දෙපැත්තම (Round Trip)" : "එක් පැත්තක් (One-Way)"}\n🛣️ *දුර:* ${data.distance_text}\n💰 *ඇස්තමේන්තුගත ගාස්තුව:* ${formatLKR(data.total_fare)}\n━━━━━━━━━━━━━━━━━━━━\n${groupContactLine}\n📌 මෙම සවාරිය සඳහා 10% ක කොමිස් මුදලක් අය කෙරේ.`;
    }

    // Admin broadcast text (Includes customer phone for direct follow-up)
    let adminBroadcastText = "";
    if (isRent) {
      const rentLocationText = data.rent_location || data.pickup_text || "N/A";
      const rentDisplay = formatLocationDisplay(rentLocationText, data.pickup_coords);
      adminBroadcastText = `🚗 *NEW RENT A CAR INQUIRY: #${orderCode}*\n━━━━━━━━━━━━━━━━━━━━\n👤 *Customer:* ${data.customer_name || "Customer"}\n📱 *Contact Phone:* ${data.customer_phone || "N/A"}\n💬 *WhatsApp:* ${data.customer_whatsapp || data.customer_phone || "N/A"}\n🚗 *Category:* ${data.rent_vehicle_category || "Car"}\n🚘 *Model Preference:* ${data.rent_model || "Any Model"}\n⏱️ *Duration:* ${data.rent_duration || "1 Day"}\n${districtAdminLine}📍 *Location:*\n${rentDisplay}\n━━━━━━━━━━━━━━━━━━━━\n👉 *Review & Confirm on Dashboard:*\nhttp://localhost:8080/dashboard/orders`;
    } else if (isDriverHire) {
      adminBroadcastText = `👨‍✈️ *NEW DRIVER HIRE REQUEST: #${orderCode}*\n━━━━━━━━━━━━━━━━━━━━\n👤 *Customer:* ${data.customer_name || "Customer"}\n${contactLine}\n🚗 *Driver For:* ${data.driver_vehicle_type || data.vehicle_name || "Driver"}\n📅 *Date & Duration:* ${data.driver_date_duration || "N/A"}\n🛣️ *Route:* ${data.route_summary || data.route || "N/A"}\n${districtAdminLine}📍 *Pickup Location:*\n${pickupDisplay}\n🏁 *Drop-off Location:*\n${dropoffDisplay}\n━━━━━━━━━━━━━━━━━━━━\n👉 *Review & Confirm on Dashboard:*\nhttp://localhost:8080/dashboard/orders`;
    } else if (isDelivery) {
      const dropoffLoc = data.delivery_location || data.dropoff_address || data.dropoff_text || "Customer Location";
      adminBroadcastText = `📦 *NEW DELIVERY ORDER: #${orderCode}*\n━━━━━━━━━━━━━━━━━━━━\n📂 *Category:* ${data.delivery_category || "General Items"}\n📝 *Products:* ${data.delivery_products || data.delivery_items || "Package"}\n${districtAdminLine}📍 *Customer Delivery Location:*\n${dropoffDisplay}\n📱 *Customer Contact:* ${data.customer_phone || "N/A"}\n💬 *Customer WhatsApp:* ${data.customer_whatsapp || data.customer_phone || "N/A"}\n━━━━━━━━━━━━━━━━━━━━\n👉 *Review & Confirm on Dashboard:*\nhttp://localhost:8080/dashboard/orders`;
    } else if (isRideNow) {
      adminBroadcastText = `🛵 *NEW SHORT TRIP BOOKING: #${orderCode}*\n━━━━━━━━━━━━━━━━━━━━\n👤 *Customer:* ${data.customer_name}\n${contactLine}\n🛵 *Vehicle:* ${data.vehicle_name}\n${districtAdminLine}📍 *Pickup Location:*\n${pickupDisplay}\n🏁 *Drop-off Location:*\n${dropoffDisplay}\n🛣️ *Distance:* ${data.distance_text}\n💰 *Estimated Fare:* ${formatLKR(data.total_fare)}\n━━━━━━━━━━━━━━━━━━━━\n👉 *Review & Confirm on Dashboard:*\nhttp://localhost:8080/dashboard/orders`;
    } else {
      // Transport: Admin receives full customer phone and whatsapp details
      const isMultiStopAdmin = Boolean(data.is_multi_stop && Array.isArray(data.route_legs) && data.route_legs.length > 0);
      const multiStopAdminBlock = isMultiStopAdmin
        ? `📍 *Pickup:* ${data.pickup_text || pickupDisplay}\n🗺️ *Multi-Stop Route (${(data.stops || []).length} Stops):*\n${data.route_legs.map((l: any, i: number) => (l.isReturnLeg || l.is_return_leg) ? `   ↩️ Return: ${l.from} → ${l.to} (${l.distanceKm ?? l.distance_km} km)` : `   ${i + 1}. ${l.from} → ${l.to} (${l.distanceKm ?? l.distance_km} km)`).join("\n")}`
        : `📍 *Pickup Location:*\n${pickupDisplay}\n🏁 *Drop-off Location:*\n${dropoffDisplay}`;

      adminBroadcastText = `🚖 *NEW TRANSPORT BOOKING: #${orderCode}*\n━━━━━━━━━━━━━━━━━━━━\n${timingHeader}👤 *Customer:* ${data.customer_name}\n${contactLine}\n🚗 *Vehicle:* ${data.vehicle_name}\n${districtAdminLine}${multiStopAdminBlock}\n🔄 *Trip Type:* ${data.trip_type === "round_trip" ? "Round Trip (Up & Down)" : "One-Way"}\n🛣️ *Distance:* ${data.distance_text}\n💰 *Estimated Fare:* ${formatLKR(data.total_fare)}\n━━━━━━━━━━━━━━━━━━━━\n👉 *Review & Confirm on Dashboard:*\nhttp://localhost:8080/dashboard/orders`;
    }

    // 1. Send strictly to Dedicated Service Admin WhatsApp Number (No leaking across services)
    const adminRecipients = new Set<string>();
    if (isRent) {
      const targetAdmin = systemSettings?.rent_admin_number?.trim() || systemSettings?.admin_whatsapp_number?.trim();
      if (targetAdmin) adminRecipients.add(targetAdmin);
    } else if (isDriverHire) {
      const targetAdmin = systemSettings?.driver_hire_admin_number?.trim() || systemSettings?.admin_whatsapp_number?.trim();
      if (targetAdmin) adminRecipients.add(targetAdmin);
    } else if (isDelivery) {
      const targetAdmin = systemSettings?.delivery_admin_number?.trim() || systemSettings?.delivery_rider_admin_number?.trim() || systemSettings?.admin_whatsapp_number?.trim();
      if (targetAdmin) adminRecipients.add(targetAdmin);
    } else {
      // Both short trips (isRideNow) and scheduled trips (isScheduled) route strictly to Hire Admin!
      const targetAdmin = systemSettings?.hire_admin_number?.trim() || systemSettings?.admin_whatsapp_number?.trim();
      if (targetAdmin) adminRecipients.add(targetAdmin);
    }

    for (const adminPhone of adminRecipients) {
      if (adminPhone) {
        console.log(`[broadcastBooking] Sending booking alert to Admin: ${adminPhone}`);
        try {
          const aRes = await fetch(`${supabaseUrl}/functions/v1/send-whatsapp-central_cab`, {
            method: "POST",
            headers: {
              Authorization: `Bearer ${supabaseServiceKey}`,
              "Content-Type": "application/json",
            },
            body: JSON.stringify({
              to: adminPhone,
              message: adminBroadcastText,
              sessionApiKey,
            }),
          });
          const aResText = await aRes.text();
          console.log(`[broadcastBooking] Admin alert dispatch to ${adminPhone} - status ${aRes.status}: ${aResText.slice(0, 100)}`);
        } catch (err) {
          console.error(`[broadcastBooking] Admin dispatch to ${adminPhone} failed:`, err);
        }
      }
    }

    // 2. Automatic broadcast to Driver Groups is disabled (manual review required in Orders Tab).
    // The admin will review/edit the hire details and click "Send" from the dashboard to broadcast to driver groups.
    console.log(`[broadcastBooking] Auto-broadcast to driver groups is disabled. Order ${orderCode} is ready for manual review & dispatch in the dashboard.`);
  } catch (broadcastErr) {
    console.error("[broadcastBooking] Error broadcasting booking:", broadcastErr);
  }
}

