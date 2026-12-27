import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { processCustomerChatStep, BotSessionState, SIMPLE_LEAD_MODE } from "./stateMachine.ts";
import { handleAdminMessage, isAdminUser, extractOrderCode, CabSystemSettings } from "./adminHandler.ts";
import { PricingSettings } from "./pricingEngine.ts";
import { runAllAutomatedTests } from "./testRunner.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
  const supabaseServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const supabase = createClient(supabaseUrl, supabaseServiceKey, {
    db: { schema: "central_cab" },
  });

  let triggerSource = "cron";
  let triggerCorrelationId = "";
  let requestAction = "";
  try {
    const body = await req.json();
    triggerSource = body?.trigger || "cron";
    triggerCorrelationId = body?.correlationId || "";
    requestAction = body?.action || "";
  } catch { /* empty body fine */ }

  if (requestAction === "run_tests") {
    console.log("[process-message-central_cab] Executing automated test suite...");
    let defaultUserId = "33806ba5-1df3-4a46-8705-49069b72a483";
    const { data: ownerUser } = await supabase.from("orders").select("user_id").limit(1).maybeSingle();
    if (ownerUser?.user_id) {
      defaultUserId = ownerUser.user_id;
    } else {
      const { data: settingUser } = await supabase.from("settings").select("user_id").limit(1).maybeSingle();
      if (settingUser?.user_id) defaultUserId = settingUser.user_id;
    }
    const testReport = await runAllAutomatedTests(supabase, supabaseUrl, supabaseServiceKey, defaultUserId);
    return new Response(JSON.stringify(testReport, null, 2), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  console.log(`[process-message-central_cab] Triggered by: ${triggerSource}${triggerCorrelationId ? ` (corr: ${triggerCorrelationId})` : ""}`);

  // 1. Recover stale messages stuck in 'processing' > 2 minutes
  await supabase
    .schema("central_cab")
    .from("message_queue")
    .update({ status: "pending", updated_at: new Date().toISOString() })
    .eq("status", "processing")
    .lt("updated_at", new Date(Date.now() - 2 * 60 * 1000).toISOString());

  // 2. Process messages in loop
  let processedCount = 0;
  const maxIterations = 10;

  for (let i = 0; i < maxIterations; i++) {
    const { data: candidates, error: fetchError } = await supabase
      .schema("central_cab")
      .from("message_queue")
      .select("*")
      .in("status", ["pending", "failed"])
      .lt("attempts", 3)
      .order("created_at", { ascending: true })
      .limit(1);

    if (fetchError || !candidates || candidates.length === 0) {
      break;
    }

    const msg = candidates[0];
    const corrId = msg.correlation_id || triggerCorrelationId || msg.id.substring(0, 8);

    // Atomically claim message
    const { data: claimed, error: claimError } = await supabase
      .schema("central_cab")
      .from("message_queue")
      .update({ status: "processing", attempts: msg.attempts + 1, updated_at: new Date().toISOString() })
      .eq("id", msg.id)
      .in("status", ["pending", "failed"])
      .select()
      .single();

    if (claimError || !claimed) {
      continue;
    }

    try {
      await handleSingleMessage(supabase, supabaseUrl, supabaseServiceKey, msg, corrId);

      await supabase
        .schema("central_cab")
        .from("message_queue")
        .update({ status: "done", processed_at: new Date().toISOString(), updated_at: new Date().toISOString() })
        .eq("id", msg.id);

      processedCount++;
      console.log(`[${corrId}] ✅ [central_cab] Processed message ${msg.id}`);
    } catch (error: any) {
      const newStatus = msg.attempts + 1 >= msg.max_attempts ? "dead" : "failed";
      console.error(`[${corrId}] ❌ [central_cab] Message ${msg.id} failed:`, error.message);
      await supabase
        .schema("central_cab")
        .from("message_queue")
        .update({
          status: newStatus,
          error_message: error.message || String(error),
          updated_at: new Date().toISOString(),
        })
        .eq("id", msg.id);
    }
  }

  return new Response(JSON.stringify({ processed: processedCount }), {
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
});

async function handleSingleMessage(
  supabase: any,
  supabaseUrl: string,
  supabaseServiceKey: string,
  msg: any,
  corrId: string
) {
  const { user_id: userId, phone_number: phoneNumber, message_text: messageText, message_type: messageType, session_api_key: sessionApiKey, raw_payload: rawPayload } = msg;

  const txt = (messageText || "").toLowerCase();
  if (
    txt.includes("புரியாத கட்டளை") ||
    txt.includes("invalid command") ||
    txt.includes("unrecognized command")
  ) {
    console.log(`[${corrId}] Detected automated bot loop from ${phoneNumber}, ignoring.`);
    return;
  }

  // 1. Fetch Central Cab Settings
  const { data: settingsList } = await supabase
    .schema("central_cab")
    .from("settings")
    .select("key, value")
    .eq("user_id", userId);

  const pricingSettings: PricingSettings = settingsList?.find((s: any) => s.key === "cab_pricing")?.value || {
    motorbike: { base_price: 200, per_km_rate: 80, coverage_km: 2, discount_percentage: 10 },
    three_wheeler: { base_price: 300, per_km_rate: 100, coverage_km: 2, discount_percentage: 10 },
    car: { base_price: 600, per_km_rate: 150, coverage_km: 3, discount_percentage: 15 },
    van: { base_price: 900, per_km_rate: 200, coverage_km: 3, discount_percentage: 15 },
    lorry: { base_price: 1500, per_km_rate: 300, coverage_km: 5, discount_percentage: 10 },
    bus: { base_price: 3000, per_km_rate: 500, coverage_km: 10, discount_percentage: 10 },
  };

  const systemSettings: CabSystemSettings = settingsList?.find((s: any) => s.key === "cab_system_settings")?.value || {
    admin_whatsapp_number: "",
    target_driver_groups: [],
  };

  const welcomeSetting = settingsList?.find((s: any) => s.key === "welcome_message")?.value || null;

  // 2. Record Inbound Message in central_cab.conversations
  await supabase
    .schema("central_cab")
    .from("conversations")
    .insert({
      user_id: userId,
      phone_number: phoneNumber,
      message: messageText || `[${messageType}]`,
      direction: "inbound",
      message_type: messageType,
      metadata: { raw: rawPayload, correlationId: corrId },
    });

  let replyText = "";

  const isVoiceWithOrderCode = (messageType === "ptt" || messageType === "audio" || Boolean(rawPayload?.directMediaUrl || rawPayload?.payload?.media?.url || rawPayload?.media?.url)) && Boolean(extractOrderCode(messageText));

  // 3. Admin Check: Route admin messages (Order ID selection + Voice Note upload) through handleAdminMessage
  if (isAdminUser(phoneNumber, systemSettings)) {
    console.log(`[${corrId}] Detected message from Admin (${phoneNumber}). Routing to handleAdminMessage...`);
    const adminResult = await handleAdminMessage(
      supabase,
      supabaseUrl,
      supabaseServiceKey,
      userId,
      phoneNumber,
      messageText || "",
      messageType || "text",
      rawPayload,
      systemSettings,
      sessionApiKey
    );

    if (adminResult?.handled && adminResult.replyText) {
      await fetch(`${supabaseUrl}/functions/v1/send-whatsapp-central_cab`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${supabaseServiceKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          to: phoneNumber,
          message: adminResult.replyText,
          sessionApiKey,
        }),
      });

      await supabase
        .schema("central_cab")
        .from("conversations")
        .insert({
          user_id: userId,
          phone_number: phoneNumber,
          message: adminResult.replyText,
          direction: "outbound",
          message_type: "text",
          metadata: { correlationId: corrId, adminHandled: true },
        });
    }
    return;
  } else {
    // 2.05 Check Human Takeover (public.chat_takeovers) OR 1-hour Auto-Pause (central_cab.settings -> bot_auto_pauses)
    const phoneDigits = String(phoneNumber || "").replace(/\D/g, "");
    const phoneVariants = Array.from(new Set([phoneNumber, phoneDigits, `${phoneDigits}@c.us`].filter(Boolean)));
    try {
      const { data: takeoverRows } = await supabase
        .from("chat_takeovers")
        .select("is_taken_over")
        .eq("user_id", userId)
        .in("phone_number", phoneVariants)
        .eq("is_taken_over", true)
        .limit(1);

      if (takeoverRows && takeoverRows.length > 0) {
        console.log(`[${corrId}] ⏸️ Human takeover active for ${phoneNumber} — skipping bot auto-reply.`);
        return;
      }

      const autoPauseMap: Record<string, string> = settingsList?.find((s: any) => s.key === "bot_auto_pauses")?.value || {};
      const pausedUntilIso = autoPauseMap[phoneDigits] || autoPauseMap[phoneNumber];
      if (pausedUntilIso && new Date(pausedUntilIso).getTime() > Date.now()) {
        console.log(`[${corrId}] ⏸️ 1-hour auto-pause active for ${phoneNumber} until ${pausedUntilIso} — skipping bot auto-reply.`);
        return;
      }
    } catch (takeoverErr) {
      console.warn(`[${corrId}] Takeover check warning:`, (takeoverErr as Error).message);
    }

    // 2.1 Register customer contact in central_cab.contact_usage for billing cycle tracking
    await registerContact(supabase, userId, phoneNumber, corrId);

    // Customer 1-on-1 state machine
    console.log(`[${corrId}] Routing to Customer State Machine for ${phoneNumber}`);
    
    // Fetch or create bot session
    const { data: sessionRecord } = await supabase
      .schema("central_cab")
      .from("bot_sessions")
      .select("*")
      .eq("phone_number", phoneNumber)
      .maybeSingle();

    let currentSession: BotSessionState = sessionRecord || {
      phone_number: phoneNumber,
      user_id: userId,
      flow_type: "IDLE",
      current_step: "WELCOME",
      session_data: {},
    };

    // Stale session guard (inactive > 3 hours resets in-progress booking to WELCOME, preserving language)
    // Disabled in SIMPLE_LEAD_MODE because stateMachine manages its own 24-hour cooldown on AWAITING_DETAILS.
    if (!SIMPLE_LEAD_MODE && sessionRecord) {
      const lastActive = sessionRecord.last_interaction || sessionRecord.updated_at;
      if (lastActive) {
        const lastActiveTime = new Date(lastActive).getTime();
        const THREE_HOURS_MS = 3 * 60 * 60 * 1000;
        const isStale = (Date.now() - lastActiveTime) > THREE_HOURS_MS;
        const isCompletedOrIdle = sessionRecord.flow_type === "IDLE" && (sessionRecord.current_step === "WELCOME" || sessionRecord.current_step === "BOOKING_COMPLETED");
        if (isStale && !isCompletedOrIdle) {
          console.log(`[${corrId}] Stale session detected for ${phoneNumber} (inactive for ${Math.round((Date.now() - lastActiveTime) / 60000)} mins). Resetting to WELCOME.`);
          currentSession = {
            phone_number: phoneNumber,
            user_id: userId,
            flow_type: "IDLE",
            current_step: "WELCOME",
            session_data: {
              language: sessionRecord.session_data?.language || "si",
            },
          };
        }
      }
    }

    // 2.2 Handle Customer "OK" confirmation for Dashboard-sent Summaries (including Duplicate orders like #Hir 030-1)
    const normalizedCustomerMsg = (messageText || "").trim().toLowerCase();
    const isOkReply = /^(ok|okay|yes|confirm|confirmed|hari|ow|ඔව්|හරි)\.?$/i.test(normalizedCustomerMsg);
    const isIdleOrCompleted =
      currentSession.flow_type === "IDLE" ||
      currentSession.current_step === "WELCOME" ||
      currentSession.current_step === "BOOKING_COMPLETED" ||
      currentSession.current_step === "LANGUAGE_CHOICE";

    if (isOkReply && isIdleOrCompleted) {
      try {
        const last9 = phoneDigits.slice(-9);
        const { data: candidateOrders } = await supabase
          .schema("central_cab")
          .from("orders")
          .select("*")
          .eq("user_id", userId)
          .in("status", ["pending", "assigned", "confirmed"])
          .order("updated_at", { ascending: false })
          .limit(15);

        const matchedOrder = (candidateOrders || []).find((ord: any) => {
          const cf = ord.custom_fields || {};
          if (!cf.saved_and_sent_to_customer || cf.customer_confirmed_ok) return false;
          const phones: string[] = [
            ord.customer_phone,
            ord.whatsapp_phone,
            ...(Array.isArray(cf.customer_sent_phones) ? cf.customer_sent_phones : []),
          ].map((p: any) => String(p || "").replace(/\D/g, ""));
          return phones.some((d) => d && (d === phoneDigits || (last9.length >= 7 && d.endsWith(last9))));
        });

        if (matchedOrder) {
          const nowIso = new Date().toISOString();
          await supabase
            .schema("central_cab")
            .from("orders")
            .update({
              custom_fields: {
                ...(matchedOrder.custom_fields || {}),
                customer_confirmed_ok: true,
                customer_confirmed_ok_at: nowIso,
              },
              updated_at: nowIso,
            })
            .eq("id", matchedOrder.id);

          const ackMsg = `✅ ඔබගේ වෙන්කිරීම (*#${matchedOrder.order_code}*) තහවුරු කරන ලදී! අපගේ කණ්ඩායම ඉක්මනින් රියදුරෙකු සම්බන්ධ කරනු ඇත. ස්තූතියි! 🙏`;
          await fetch(`${supabaseUrl}/functions/v1/send-whatsapp-central_cab`, {
            method: "POST",
            headers: { Authorization: `Bearer ${supabaseServiceKey}`, "Content-Type": "application/json" },
            body: JSON.stringify({ to: phoneNumber, message: ackMsg, sessionApiKey }),
          });
          await supabase
            .schema("central_cab")
            .from("conversations")
            .insert({
              user_id: userId,
              phone_number: phoneNumber,
              message: ackMsg,
              direction: "outbound",
              message_type: "text",
              metadata: { correlationId: corrId, orderCode: matchedOrder.order_code, customerOkAck: true },
            });

          const svc = String(matchedOrder.service_type || "").toLowerCase();
          const targetAdminPhone = (
            svc.includes("rent")
              ? (systemSettings?.rent_admin_number || systemSettings?.admin_whatsapp_number)
              : svc.includes("driver")
                ? (systemSettings?.driver_hire_admin_number || systemSettings?.admin_whatsapp_number)
                : (systemSettings?.hire_admin_number || systemSettings?.admin_whatsapp_number)
          )?.trim();

          if (targetAdminPhone) {
            const adminAlert = `✅ *Customer Confirmed Summary (#${matchedOrder.order_code})*\n━━━━━━━━━━━━━━━━━━━━\n👤 *Customer:* ${matchedOrder.customer_name || "Guest"} (${phoneNumber})\n🚗 *Vehicle:* ${matchedOrder.vehicle_type || "N/A"}\n📍 *Route:* ${matchedOrder.pickup_address || "N/A"}${matchedOrder.dropoff_address ? ` → ${matchedOrder.dropoff_address}` : ""}\n💰 *Fare:* Rs ${Number(matchedOrder.total_fare || 0).toLocaleString("en-US")}\n━━━━━━━━━━━━━━━━━━━━\nCustomer replied *OK*. Ready to dispatch to driver groups!`;
            await fetch(`${supabaseUrl}/functions/v1/send-whatsapp-central_cab`, {
              method: "POST",
              headers: { Authorization: `Bearer ${supabaseServiceKey}`, "Content-Type": "application/json" },
              body: JSON.stringify({ to: targetAdminPhone, message: adminAlert, sessionApiKey }),
            }).catch((e) => console.warn(`[${corrId}] Admin OK alert warning:`, e));
          }
          // Mark session as BOOKING_COMPLETED so follow-up messages (e.g. pickup map pins) aren't treated as brand-new leads
          await supabase
            .schema("central_cab")
            .from("bot_sessions")
            .upsert({
              phone_number: phoneNumber,
              user_id: userId,
              flow_type: "IDLE",
              current_step: "BOOKING_COMPLETED",
              session_data: {
                ...(currentSession.session_data || {}),
                last_order_code: matchedOrder.order_code,
              },
              last_interaction: nowIso,
              updated_at: nowIso,
            });

          console.log(`[${corrId}] ✅ Customer OK matched dashboard-sent order #${matchedOrder.order_code}; Admin notified.`);
          return;
        }
      } catch (okErr) {
        console.warn(`[${corrId}] Customer OK check warning:`, (okErr as Error).message);
      }
    }

    const stepResult = await processCustomerChatStep(
      supabase,
      supabaseUrl,
      supabaseServiceKey,
      userId,
      phoneNumber,
      messageText,
      messageType,
      rawPayload,
      currentSession,
      pricingSettings,
      systemSettings,
      sessionApiKey,
      welcomeSetting
    );

    replyText = stepResult.replyText;
    const stepPoll = stepResult.poll;
    const stepMediaUrl = stepResult.mediaUrl;
    const stepFollowUpMessages = Array.isArray(stepResult.followUpMessages)
      ? stepResult.followUpMessages.filter((m) => typeof m === "string" && m.trim().length > 0)
      : [];

    // Persist updated session
    await supabase
      .schema("central_cab")
      .from("bot_sessions")
      .upsert({
        phone_number: phoneNumber,
        user_id: userId,
        flow_type: stepResult.nextFlow,
        current_step: stepResult.nextStep,
        session_data: stepResult.sessionData,
        last_interaction: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      });

    // Save/update lead record when trip details or voice note lead arrives
    if (stepResult.leadUpdate) {
      try {
        const customerName =
          rawPayload?.payload?._data?.notifyName ||
          rawPayload?.notifyName ||
          rawPayload?._data?.notifyName ||
          null;
        await supabase
          .schema("central_cab")
          .from("leads")
          .upsert(
            {
              user_id: userId,
              phone_number: phoneNumber,
              normal_phone: phoneDigits || phoneNumber,
              ...(customerName ? { customer_name: customerName } : {}),
              status: "new",
              lead_source: "whatsapp",
              custom_fields: {
                last_lead_message: stepResult.leadUpdate.message,
                is_voice: Boolean(stepResult.leadUpdate.isVoice),
                last_lead_at: new Date().toISOString(),
              },
            },
            { onConflict: "user_id,phone_number" }
          );
      } catch (leadErr) {
        console.warn(`[${corrId}] Lead upsert warning:`, (leadErr as Error).message);
      }
    }

    // Send WhatsApp Lead Alert to Admin number
    if (stepResult.adminAlertText) {
      const targetAdminPhone = (
        systemSettings?.hire_admin_number ||
        systemSettings?.admin_whatsapp_number ||
        ""
      ).trim();
      if (targetAdminPhone) {
        try {
          console.log(`[${corrId}] Sending New Lead Alert to admin ${targetAdminPhone}`);
          await fetch(`${supabaseUrl}/functions/v1/send-whatsapp-central_cab`, {
            method: "POST",
            headers: {
              Authorization: `Bearer ${supabaseServiceKey}`,
              "Content-Type": "application/json",
            },
            body: JSON.stringify({
              to: targetAdminPhone,
              message: stepResult.adminAlertText,
              sessionApiKey,
            }),
          });
        } catch (alertErr) {
          console.warn(`[${corrId}] Admin Lead Alert warning:`, (alertErr as Error).message);
        }
      }
    }

    // 4. Send outbound WhatsApp reply, follow-up form, or poll if generated
    if (replyText || stepPoll || stepMediaUrl || stepFollowUpMessages.length > 0) {
      let mediaSentOk = false;
      if (stepMediaUrl) {
        console.log(`[${corrId}] Outbound media to ${phoneNumber}: ${stepMediaUrl}`);
        try {
          const mediaRes = await fetch(`${supabaseUrl}/functions/v1/send-whatsapp-central_cab`, {
            method: "POST",
            headers: {
              Authorization: `Bearer ${supabaseServiceKey}`,
              "Content-Type": "application/json",
            },
            body: JSON.stringify({
              to: phoneNumber,
              mediaUrl: stepMediaUrl,
              message: replyText || undefined,
              sessionApiKey,
            }),
          });
          if (mediaRes.ok) {
            const mJson = await mediaRes.json().catch(() => ({}));
            if (mJson.success) {
              mediaSentOk = true;
              await supabase
                .schema("central_cab")
                .from("conversations")
                .insert({
                  user_id: userId,
                  phone_number: phoneNumber,
                  message: replyText || "[media]",
                  direction: "outbound",
                  message_type: "image",
                  metadata: { correlationId: corrId, mediaUrl: stepMediaUrl },
                });
            }
          }
        } catch (err) {
          console.error("Media send error:", err);
        }
      }

      // Send text message if no poll, or if explicitly configured (e.g. welcome message before language poll)
      // If mediaUrl was already sent with replyText caption, do not duplicate text
      const shouldSendText = replyText && replyText.trim() && (!mediaSentOk) && (!stepPoll || stepResult.sendTextWithPoll);
      if (shouldSendText) {
        console.log(`[${corrId}] Outbound reply to ${phoneNumber}: ${replyText.substring(0, 60)}`);
        
        await fetch(`${supabaseUrl}/functions/v1/send-whatsapp-central_cab`, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${supabaseServiceKey}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            to: phoneNumber,
            message: replyText,
            sessionApiKey,
          }),
        });

        // Record Outbound in central_cab.conversations
        await supabase
          .schema("central_cab")
          .from("conversations")
          .insert({
            user_id: userId,
            phone_number: phoneNumber,
            message: replyText,
            direction: "outbound",
            message_type: "text",
            metadata: { correlationId: corrId },
          });
      }

      // Send sequential follow-up messages (e.g. 10-point Sinhala Trip Details Form after Welcome)
      for (const followUpMsg of stepFollowUpMessages) {
        console.log(`[${corrId}] Outbound follow-up message to ${phoneNumber}: ${followUpMsg.substring(0, 60)}`);

        await fetch(`${supabaseUrl}/functions/v1/send-whatsapp-central_cab`, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${supabaseServiceKey}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            to: phoneNumber,
            message: followUpMsg,
            sessionApiKey,
          }),
        });

        await supabase
          .schema("central_cab")
          .from("conversations")
          .insert({
            user_id: userId,
            phone_number: phoneNumber,
            message: followUpMsg,
            direction: "outbound",
            message_type: "text",
            metadata: { correlationId: corrId, followUp: true },
          });
      }

      if (stepPoll) {
        console.log(`[${corrId}] Outbound poll to ${phoneNumber}: ${stepPoll.name} (${stepPoll.options.length} options)`);

        await fetch(`${supabaseUrl}/functions/v1/send-whatsapp-central_cab`, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${supabaseServiceKey}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            to: phoneNumber,
            poll: stepPoll,
            sessionApiKey,
          }),
        });

        // Record Poll in central_cab.conversations
        await supabase
          .schema("central_cab")
          .from("conversations")
          .insert({
            user_id: userId,
            phone_number: phoneNumber,
            message: `[Poll] ${stepPoll.name}\n${stepPoll.options.join("\n")}`,
            direction: "outbound",
            message_type: "poll",
            metadata: { correlationId: corrId, poll: stepPoll },
          });
      }
    }
  }
}

/** Normalize a WhatsApp identifier to a stable contact key (digits only). */
export function normalizeContactKey(raw: string): string {
  return String(raw || "").split("@")[0].replace(/\D/g, "");
}

/** Start of the current billing cycle for a profile. */
export function cycleStart(billingCycleStart: string | null | undefined): string {
  if (!billingCycleStart) {
    const d = new Date();
    d.setDate(1);
    d.setHours(0, 0, 0, 0);
    return d.toISOString();
  }
  const now = new Date();
  const current = new Date(billingCycleStart);
  while (true) {
    const next = new Date(current);
    next.setMonth(next.getMonth() + 1);
    if (next > now) break;
    current.setTime(next.getTime());
  }
  return current.toISOString();
}

/**
 * Registers an inbound contact against the current billing cycle in central_cab.contact_usage.
 */
async function registerContact(supabase: any, userId: string, phoneNumber: string, corrId: string) {
  try {
    const key = normalizeContactKey(phoneNumber);
    if (!key) return { blocked: false, isNew: false };

    const { data: profile } = await supabase
      .schema("central_cab")
      .from("profiles")
      .select("billing_cycle_start, addon_contacts, plan_tier")
      .eq("user_id", userId)
      .maybeSingle();

    const periodStart = cycleStart(profile?.billing_cycle_start);

    const { data: existing } = await supabase
      .schema("central_cab")
      .from("contact_usage")
      .select("id")
      .eq("user_id", userId)
      .eq("phone_number", key)
      .eq("period_start", periodStart)
      .maybeSingle();

    if (existing) return { blocked: false, isNew: false };

    // New contact — enforce allowance before counting them in
    const { data: platformLimits } = await supabase
      .schema("central_cab")
      .from("platform_settings")
      .select("value")
      .eq("key", "plan_limits")
      .maybeSingle();

    const tier = profile?.plan_tier || "free";
    const tierLimits = platformLimits?.value?.[tier] || {};
    const limit = (tierLimits.contacts_per_month || 50) + (profile?.addon_contacts || 0);

    const { data: used } = await supabase
      .schema("central_cab")
      .rpc("get_contact_usage", {
        _user_id: userId,
        _since: periodStart,
      });

    if ((used || 0) >= limit) {
      console.log(`[${corrId}] Contact limit ${used}/${limit} reached for user ${userId}`);
      return { blocked: true, isNew: true };
    }

    await supabase
      .schema("central_cab")
      .from("contact_usage")
      .insert({ user_id: userId, phone_number: key, period_start: periodStart });

    console.log(`[${corrId}] New contact registered (${(used || 0) + 1}/${limit}) for user ${userId}`);
    return { blocked: false, isNew: true };
  } catch (e) {
    console.error(`[${corrId}] registerContact failed:`, e);
    return { blocked: false, isNew: false };
  }
}

