// ============================================================================
// Central Cabs - Category Sub-File: Transport Flow (Cab / Hire / Ride)
// Handles "Ride Now" (immediate) & "Schedule Ride" (advance reservation)
// ============================================================================

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import {
  getGoogleMapsDistance,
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
        return {
          replyText: getStepPromptText("CAB_FLOW", "CAB_SCHEDULE_DATE", lang),
          nextFlow: "CAB_FLOW",
          nextStep: "CAB_SCHEDULE_DATE",
          sessionData: data,
        };
      } else if (isMultiDestinationChoice(trimmed)) {
        data.destination_type = "multiple";
        return {
          replyText: getMultiDestinationNotice(lang),
          poll: getReturnToMenuPoll(lang),
          sendTextWithPoll: true,
          nextFlow: "CAB_FLOW",
          nextStep: "CAB_MULTI_DEST_INFO",
          sessionData: data,
        };
      } else {
        return await invalidFallback(
          getStepPromptText("CAB_FLOW", "CAB_DESTINATION_CHOICE", lang),
          getDestinationTypePoll(lang)
        );
      }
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

      // In New Price-First 11-Step Flow, Pickup/Dropoff/Fare are already calculated -> go straight to Final Confirmation!
      if (data.pickup_text && data.dropoff_text && data.total_fare) {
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
          const modelPriceLines = availableModels.map((m, idx) => {
            const mf = calculateFare(distKm, distText, vehicleKey, tripType, pricingSettings, m);
            const mExtra = computeExtraKmRate(mf.totalFare, distKm, tripType, mf.perKmRate);
            return `${idx + 1}. *${m.name}* – Rs. ${mf.totalFare.toLocaleString("en-US")} (Extra per KM - Rs. ${mExtra})`;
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
        data.vehicle_model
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
      const interestPrompt = lang === "en"
        ? `🚗 *Selected:* ${data.vehicle_name}\n💰 *Estimated Fare:* Rs. ${fareResult.totalFare.toLocaleString("en-US")}\n➕ *Extra per KM:* Rs. ${extraKmRate}\n\nWould you like to book a vehicle at these prices?`
        : `🚗 *තෝරාගත් වාහනය:* ${data.vehicle_name}\n💰 *ඇස්තමේන්තුගත ගාස්තුව:* Rs. ${fareResult.totalFare.toLocaleString("en-US")}\n➕ *Extra per KM:* Rs. ${extraKmRate}\n\nමේ මිල ගණන් අනුව ඔබ වාහනයක් වෙන්කරවා ගැනීමට කැමතිද?`;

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
            const modelPriceLines = switchedModels.map((m, idx) => {
              const mf = calculateFare(distKm, distText, switchedKey, tripType, pricingSettings, m);
              const mExtra = computeExtraKmRate(mf.totalFare, distKm, tripType, mf.perKmRate);
              return `${idx + 1}. *${m.name}* – Rs. ${mf.totalFare.toLocaleString("en-US")} (Extra per KM - Rs. ${mExtra})`;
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
            const fareResult: FareCalculationResult = calculateFare(distKm, distText, switchedKey, tripType, pricingSettings);
            data.distance_km = fareResult.distanceKm;
            data.distance_text = fareResult.distanceText;
            data.base_price = fareResult.basePrice;
            data.per_km_rate = fareResult.perKmRate;
            data.coverage_km = fareResult.coverageKm;
            data.gross_fare = fareResult.grossFare;
            data.discount_amount = fareResult.discountAmount;
            data.total_fare = fareResult.totalFare;

            const extraKmRate = computeExtraKmRate(fareResult.totalFare, distKm, tripType, fareResult.perKmRate);
            const interestPrompt = lang === "en"
              ? `🚗 *Selected:* ${data.vehicle_name}\n💰 *Estimated Fare:* Rs. ${fareResult.totalFare.toLocaleString("en-US")}\n➕ *Extra per KM:* Rs. ${extraKmRate}\n\nWould you like to book a vehicle at these prices?`
              : `🚗 *තෝරාගත් වාහනය:* ${data.vehicle_name}\n💰 *ඇස්තමේන්තුගත ගාස්තුව:* Rs. ${fareResult.totalFare.toLocaleString("en-US")}\n➕ *Extra per KM:* Rs. ${extraKmRate}\n\nමේ මිල ගණන් අනුව ඔබ වාහනයක් වෙන්කරවා ගැනීමට කැමතිද?`;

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
        matchedModel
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
      const interestPrompt = lang === "en"
        ? `🚗 *Selected:* ${data.vehicle_name}\n💰 *Estimated Fare:* Rs. ${fareResult.totalFare.toLocaleString("en-US")}\n➕ *Extra per KM:* Rs. ${extraKmRate}\n\nWould you like to book a vehicle at these prices?`
        : `🚗 *තෝරාගත් වාහනය:* ${data.vehicle_name}\n💰 *ඇස්තමේන්තුගත ගාස්තුව:* Rs. ${fareResult.totalFare.toLocaleString("en-US")}\n➕ *Extra per KM:* Rs. ${extraKmRate}\n\nමේ මිල ගණන් අනුව ඔබ වාහනයක් වෙන්කරවා ගැනීමට කැමතිද?`;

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

      // Check if user gave both From and To in one message (e.g. "Kandy to Colombo" or "Kandy -> Colombo" or "Kandy සිට Colombo")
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

      let locText = trimmed;
      let locCoords: any = null;
      if (isValidLocationInput(trimmed, rawPayload)) {
        const loc = extractLocation(trimmed, rawPayload);
        locText = loc.text || trimmed;
        locCoords = loc.coords;
      }

      data.pickup_text = locText;
      data.pickup_coords = locCoords;

      const toPrompt = lang === "en"
        ? "📍 *Please enter your destination District and Town/Village* (e.g. Colombo / Maradana)"
        : "📍 *ඔබ ගමන අවසන් කරන දිස්ත්‍රික්කය සහ ගම සඳහන් කරන්න* (උදා - කොලඹ / මරදාන)";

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
      if (isValidLocationInput(trimmed, rawPayload)) {
        const loc = extractLocation(trimmed, rawPayload);
        locText = loc.text || trimmed;
        locCoords = loc.coords;
      }

      data.dropoff_text = locText;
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

      // Distance via Google Maps API
      let distanceKm = 10;
      let distanceText = "10.0 km";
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
          // If distance calculation could not automatically map coordinates, provide an approximate base distance
          // Admin can review and refine exact Km and fare in dashboard before dispatching
          distanceKm = 10;
          distanceText = "10 KM (Approx)";
        }
      } catch (err) {
        console.warn("Distance Matrix calculation notice:", err);
        distanceKm = 10;
        distanceText = "10 KM (Approx)";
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
        const f = calculateFare(distanceKm, distanceText, k, tripType, pricingSettings);
        const extraKm = computeExtraKmRate(f.totalFare, distanceKm, tripType, f.perKmRate);
        return `${idx + 1}. ${icon} *${label}* – Rs. ${f.totalFare.toLocaleString("en-US")} _(Extra per KM - Rs. ${extraKm})_`;
      }).join("\n");

      const tripLabel = tripType === "round_trip"
        ? (lang === "en" ? "Up & Down (Round Trip)" : "යාමට සහ ඒමට (Up & Down)")
        : (lang === "en" ? "One Way" : "යාමට පමණක් (One Way)");

      const priceDisplayMsg = lang === "en"
        ? `😊 *Here are the estimated prices for your trip.*\n🛣️ *Distance:* ${distanceText} (${tripLabel})\n━━━━━━━━━━━━━━━━━━━━\n${priceLines}\n━━━━━━━━━━━━━━━━━━━━\nPlease select your preferred vehicle:`
        : `😊 *මෙන්න ඔබේ ගමනට ඇස්තමේන්තුගත මිල ගණන්.*\n🛣️ *දුර:* ${distanceText} (${tripLabel})\n━━━━━━━━━━━━━━━━━━━━\n${priceLines}\n━━━━━━━━━━━━━━━━━━━━\nඔබට පහසු වාහනය තෝරාගන්න:`;

      return {
        replyText: priceDisplayMsg,
        poll: getVehiclePoll(lang, false, isRideNow ? "now" : "schedule", pricingSettings),
        sendTextWithPoll: true,
        nextFlow: "CAB_FLOW",
        nextStep: "CAB_VEHICLE",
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

          // Recalculate Fare with new trip type
          const fareResult: FareCalculationResult = calculateFare(
            data.distance_km || 10,
            data.distance_text || "10.0 km",
            data.vehicle_key || "car",
            newTripType,
            pricingSettings,
            data.vehicle_model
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
  const urlMatch = cleanText.match(/https?:\/\/(?:maps\.google\.com|goo\.gl|maps\.app\.goo\.gl)\/[^\s]+/i);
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

      groupBroadcastText = `🚖 *නව ප්‍රවාහන වෙන්කිරීමක්: ${orderCode}*\n━━━━━━━━━━━━━━━━━━━━\n${timingHeader}👤 *පාරිභෝගිකයා:* ${data.customer_name}\n🚗 *වාහනය:* ${data.vehicle_name}\n${districtGroupLine}📍 *ආරම්භක ස්ථානය (Pickup):*\n${pickupDisplay}\n🏁 *ගමනාන්තය (Drop-off):*\n${dropoffDisplay}\n🔄 *ගමන් වර්ගය:* ${data.trip_type === "round_trip" ? "දෙපැත්තම (Round Trip)" : "එක් පැත්තක් (One-Way)"}\n🛣️ *දුර:* ${data.distance_text}\n💰 *ඇස්තමේන්තුගත ගාස්තුව:* ${formatLKR(data.total_fare)}\n━━━━━━━━━━━━━━━━━━━━\n${groupContactLine}\n📌 මෙම සවාරිය සඳහා 10% ක කොමිස් මුදලක් අය කෙරේ.`;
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
      adminBroadcastText = `🚖 *NEW TRANSPORT BOOKING: #${orderCode}*\n━━━━━━━━━━━━━━━━━━━━\n${timingHeader}👤 *Customer:* ${data.customer_name}\n${contactLine}\n🚗 *Vehicle:* ${data.vehicle_name}\n${districtAdminLine}📍 *Pickup Location:*\n${pickupDisplay}\n🏁 *Drop-off Location:*\n${dropoffDisplay}\n🔄 *Trip Type:* ${data.trip_type === "round_trip" ? "Round Trip (Up & Down)" : "One-Way"}\n🛣️ *Distance:* ${data.distance_text}\n💰 *Estimated Fare:* ${formatLKR(data.total_fare)}\n━━━━━━━━━━━━━━━━━━━━\n👉 *Review & Confirm on Dashboard:*\nhttp://localhost:8080/dashboard/orders`;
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

