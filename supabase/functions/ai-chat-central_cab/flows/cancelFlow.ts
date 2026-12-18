// ============================================================================
// Central Cabs - Category Sub-File: Cancellation Flow
// Finds active orders and safely processes customer cancellations
// ============================================================================

import { CabSystemSettings } from "../adminHandler.ts";
import {
  SupportedLanguage,
  isAffirmativeInput,
  isNegativeInput,
  getCategoryPoll,
  getCancelConfirmPoll,
  getStepPromptText,
  getCancellationSuccessMessage,
} from "../i18n.ts";
import { StepProcessResult } from "./types.ts";
import { runInBackground } from "./cabFlow.ts";

export async function handleCancelFlowStep(
  supabase: any,
  supabaseUrl: string,
  supabaseServiceKey: string,
  userId: string,
  phoneNumber: string,
  trimmed: string,
  step: string,
  sessionData: any,
  lang: SupportedLanguage,
  systemSettings: CabSystemSettings,
  sessionApiKey: string,
  invalidFallback: (prompt: string, poll?: any) => Promise<StepProcessResult>
): Promise<StepProcessResult> {
  if (step === "CANCEL_CONFIRM") {
    if (isAffirmativeInput(trimmed)) {
      const orderCode = sessionData?.target_order_code;
      const serviceType = sessionData?.service_type || "Booking";

      if (orderCode) {
        // Fetch order to check if it was previously dispatched to driver groups
        const { data: existingOrder } = await supabase
          .schema("central_cab")
          .from("orders")
          .select("id, status, broadcasted_groups")
          .eq("order_code", orderCode)
          .maybeSingle();

        const wasDispatched = Boolean(
          existingOrder?.status === "assigned" ||
          existingOrder?.status === "driver_assigned" ||
          (Array.isArray(existingOrder?.broadcasted_groups) && existingOrder.broadcasted_groups.length > 0)
        );

        // 1. Immediately update orders table in DB
        await supabase
          .schema("central_cab")
          .from("orders")
          .update({ status: "cancelled", updated_at: new Date().toISOString() })
          .eq("order_code", orderCode);

        // 2. Cancel pending broadcast queue items immediately so driver groups don't receive them
        try {
          await supabase
            .schema("central_cab")
            .from("order_broadcast_queue")
            .update({ status: "cancelled", updated_at: new Date().toISOString() })
            .eq("order_code", orderCode)
            .eq("status", "pending");
        } catch (qErr) {
          console.warn(`[handleCancelFlowStep] Error cancelling broadcast queue for ${orderCode}:`, qErr);
        }

        // 3. Forward cancellation alert to admin (and only to driver groups IF the order was already dispatched)
        runInBackground(
          broadcastCancellation(
            supabaseUrl,
            supabaseServiceKey,
            sessionApiKey,
            orderCode,
            serviceType,
            phoneNumber,
            systemSettings,
            wasDispatched,
            existingOrder?.broadcasted_groups
          )
        );
      }

      return {
        replyText: `${getCancellationSuccessMessage(orderCode, lang)}\n\n${getStepPromptText("IDLE", "CATEGORY_CHOICE", lang)}`,
        poll: getCategoryPoll(lang),
        nextFlow: "IDLE",
        nextStep: "CATEGORY_CHOICE",
        sessionData: { language: lang },
      };
    } else if (isNegativeInput(trimmed)) {
      const cancelMsg = lang === "en" ? "Order cancellation discarded.\n\n" : "Order එක Cancel කිරීම අත්හැර දමන ලදී.\n\n";
      return {
        replyText: cancelMsg + getStepPromptText("IDLE", "CATEGORY_CHOICE", lang),
        poll: getCategoryPoll(lang),
        nextFlow: "IDLE",
        nextStep: "CATEGORY_CHOICE",
        sessionData: { language: lang },
      };
    } else {
      const confirmErr = lang === "en"
        ? "⚠️ Please reply *Yes* to cancel order or *No* to keep order."
        : "⚠️ කරුණාකර Order එක Cancel කිරීමට *Yes* ලෙස හෝ අත්හැරීමට *No* ලෙස Reply කරන්න.";
      return await invalidFallback(confirmErr, getCancelConfirmPoll(lang));
    }
  }

  return {
    replyText: getStepPromptText("IDLE", "CATEGORY_CHOICE", lang),
    poll: getCategoryPoll(lang),
    nextFlow: "IDLE",
    nextStep: "CATEGORY_CHOICE",
    sessionData: { language: lang },
  };
}

export async function startCancelFlow(
  supabase: any,
  userId: string,
  phoneNumber: string,
  currentStep: string,
  lang: SupportedLanguage = "si",
  welcomeSetting?: any
): Promise<StepProcessResult> {
  const cleanPhone = phoneNumber.replace(/\D/g, "");
  let altPhone = cleanPhone;
  if (cleanPhone.startsWith("94") && cleanPhone.length === 11) {
    altPhone = "0" + cleanPhone.slice(2);
  } else if (cleanPhone.startsWith("0") && cleanPhone.length === 10) {
    altPhone = "94" + cleanPhone.slice(1);
  }

  const orConditions = [`whatsapp_phone.eq.${phoneNumber}`];
  if (cleanPhone) {
    orConditions.push(
      `whatsapp_phone.eq.${cleanPhone}`,
      `customer_phone.eq.${cleanPhone}`,
      `customer_phone.eq.${altPhone}`
    );
  }

  const { data: activeOrders, error } = await supabase
    .schema("central_cab")
    .from("orders")
    .select("order_code, service_type, customer_phone, whatsapp_phone")
    .eq("user_id", userId)
    .or(orConditions.join(","))
    .in("status", ["pending", "confirmed", "assigned", "driver_assigned"])
    .order("created_at", { ascending: false })
    .limit(1);

  if (error) {
    console.error("[startCancelFlow] Query error:", error);
  }

  let activeOrder = activeOrders && activeOrders.length > 0 ? activeOrders[0] : null;

  // Fallback: check with ilike
  if (!activeOrder && cleanPhone && cleanPhone.length >= 8) {
    const { data: fallbackOrders } = await supabase
      .schema("central_cab")
      .from("orders")
      .select("order_code, service_type, customer_phone, whatsapp_phone")
      .eq("user_id", userId)
      .ilike("whatsapp_phone", `%${cleanPhone}%`)
      .in("status", ["pending", "confirmed", "assigned", "driver_assigned"])
      .order("created_at", { ascending: false })
      .limit(1);

    if (fallbackOrders && fallbackOrders.length > 0) {
      activeOrder = fallbackOrders[0];
    }
  }

  if (activeOrder) {
    const askMsg = lang === "en"
      ? `You have an active booking (Order ID: *${activeOrder.order_code}*).\nWould you like to cancel it?`
      : `ඔබට දැනටමත් Active Order එකක් ඇත (Order ID: *${activeOrder.order_code}*).\nඔබට එය Cancel කිරීමට අවශ්‍යද?`;

    return {
      replyText: askMsg,
      poll: getCancelConfirmPoll(lang),
      nextFlow: "CANCEL_FLOW",
      nextStep: "CANCEL_CONFIRM",
      sessionData: { target_order_code: activeOrder.order_code, service_type: activeOrder.service_type, language: lang },
    };
  }

  const noOrderMsg = lang === "en"
    ? "You do not have any active booking right now.\n\n"
    : "ඔබට දැනට Active Booking එකක් නොමැත.\n\n";

  return {
    replyText: noOrderMsg + getStepPromptText("IDLE", "CATEGORY_CHOICE", lang),
    poll: getCategoryPoll(lang),
    nextFlow: "IDLE",
    nextStep: "CATEGORY_CHOICE",
    sessionData: { language: lang },
  };
}

export async function broadcastCancellation(
  supabaseUrl: string,
  supabaseServiceKey: string,
  sessionApiKey: string,
  orderCode: string,
  serviceType: string,
  phoneNumber: string,
  systemSettings: CabSystemSettings,
  wasDispatched: boolean = false,
  broadcastedGroups?: any[]
) {
  try {
    const adminCancelText = `🚫 *ORDER CANCELLED BY CUSTOMER*\n━━━━━━━━━━━━━━━━━━━━\n🆔 *Order ID:* ${orderCode}\n📁 *Service:* ${serviceType}\n📱 *Customer:* ${phoneNumber}\n━━━━━━━━━━━━━━━━━━━━\nThis booking has been cancelled and is no longer available.`;
    const groupCancelText = `🚫 *ඇණවුම අවලංගු කරන ලදී (Order Cancelled)*\n━━━━━━━━━━━━━━━━━━━━\n🆔 *Order Code:* ${orderCode}\n📁 *සේවාව:* ${serviceType}\n━━━━━━━━━━━━━━━━━━━━\nමෙම වෙන්කිරීම පාරිභෝගිකයා විසින් අවලංගු කර ඇති බැවින් තවදුරටත් වලංගු නොවේ.`;

    // 1. Always notify Admin WhatsApp
    const adminRecipients = new Set<string>();
    if (systemSettings?.admin_whatsapp_number) {
      adminRecipients.add(systemSettings.admin_whatsapp_number.trim());
    }
    const sType = (serviceType || "").toLowerCase();
    if (sType.includes("rent") && systemSettings?.rent_admin_number) {
      adminRecipients.add(systemSettings.rent_admin_number.trim());
    } else if (sType.includes("driver") && systemSettings?.driver_hire_admin_number) {
      adminRecipients.add(systemSettings.driver_hire_admin_number.trim());
    } else if (sType.includes("delivery") && systemSettings?.delivery_admin_number) {
      adminRecipients.add(systemSettings.delivery_admin_number.trim());
    } else if (systemSettings?.hire_admin_number) {
      adminRecipients.add(systemSettings.hire_admin_number.trim());
    }

    const adminPromises: Promise<any>[] = [];
    for (const adminPhone of adminRecipients) {
      if (adminPhone) {
        adminPromises.push(
          fetch(`${supabaseUrl}/functions/v1/send-whatsapp-central_cab`, {
            method: "POST",
            headers: {
              Authorization: `Bearer ${supabaseServiceKey}`,
              "Content-Type": "application/json",
            },
            body: JSON.stringify({
              to: adminPhone,
              message: adminCancelText,
              sessionApiKey,
            }),
          }).catch(err => console.error(`Admin cancel alert failed for ${adminPhone}:`, err))
        );
      }
    }
    await Promise.allSettled(adminPromises);

    // 2. Only notify Driver Groups IF the order was previously dispatched to them!
    if (!wasDispatched) {
      console.log(`[broadcastCancellation] Order ${orderCode} was not dispatched to driver groups. Skipping group cancellation broadcast.`);
      return;
    }

    let driverGroups: any[] = [];
    if (sType.includes("delivery")) {
      const deliveryDriverGroups = systemSettings?.delivery_driver_groups || [];
      const deliveryRiderGroups = systemSettings?.delivery_rider_groups || [];
      driverGroups = [...deliveryDriverGroups, ...deliveryRiderGroups];
    } else if (sType.includes("rent")) {
      driverGroups = systemSettings?.rent_a_car_groups?.length
        ? systemSettings.rent_a_car_groups
        : [];
    } else if (sType.includes("driver")) {
      driverGroups = systemSettings?.driver_hire_groups?.length
        ? systemSettings.driver_hire_groups
        : [];
    } else {
      driverGroups = systemSettings?.hire_driver_groups?.length
        ? systemSettings.hire_driver_groups
        : (systemSettings?.target_driver_groups || []);
    }

    const groupPromises: Promise<any>[] = [];
    for (const group of driverGroups) {
      const targetChatId = group.chat_id || (group.id?.includes("@g.us") ? group.id : null);
      if (targetChatId) {
        console.log(`[broadcastCancellation] Forwarding cancellation to group: ${group.name} (${targetChatId})`);
        groupPromises.push(
          fetch(`${supabaseUrl}/functions/v1/send-whatsapp-central_cab`, {
            method: "POST",
            headers: {
              Authorization: `Bearer ${supabaseServiceKey}`,
              "Content-Type": "application/json",
            },
            body: JSON.stringify({
              to: targetChatId,
              message: groupCancelText,
              sessionApiKey,
            }),
          }).catch(err => console.error(`Group cancel alert ${group.name} (${targetChatId}) failed:`, err))
        );
      }
    }
    await Promise.allSettled(groupPromises);
  } catch (err) {
    console.error("[broadcastCancellation] Unexpected error:", err);
  }
}
