import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

const COLOMBO_OFFSET_MS = 5.5 * 60 * 60 * 1000; // Asia/Colombo UTC+05:30 (no DST)
const SEND_DELAY_MS = 2500;

function formatLKR(amount: number | string | null | undefined): string {
  const num = Number(amount || 0);
  if (!Number.isFinite(num)) return "Rs. 0";
  return `Rs. ${Math.round(num).toLocaleString("en-US")}`;
}

function getColomboDatePlusDays(daysAhead: number): string {
  const nowColombo = new Date(Date.now() + COLOMBO_OFFSET_MS);
  nowColombo.setUTCDate(nowColombo.getUTCDate() + daysAhead);
  const y = nowColombo.getUTCFullYear();
  const m = String(nowColombo.getUTCMonth() + 1).padStart(2, "0");
  const d = String(nowColombo.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function extractIsoDate(raw: unknown): string | null {
  const str = String(raw || "").trim();
  if (!str) return null;

  // Match YYYY-MM-DD or YYYY/MM/DD
  const isoMatch = str.match(/\b(20\d{2})[-/](\d{1,2})[-/](\d{1,2})\b/);
  if (isoMatch) {
    const y = Number(isoMatch[1]);
    const m = Number(isoMatch[2]);
    const d = Number(isoMatch[3]);
    if (m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
    }
  }

  // Match DD/MM/YYYY or DD-MM-YYYY
  const dmyMatch = str.match(/\b(\d{1,2})[-/](\d{1,2})[-/](20\d{2})\b/);
  if (dmyMatch) {
    const d = Number(dmyMatch[1]);
    const m = Number(dmyMatch[2]);
    const y = Number(dmyMatch[3]);
    if (m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
    }
  }

  return null;
}

function extractTripStartDate(order: any): string | null {
  const cf = order?.custom_fields || {};
  return (
    extractIsoDate(cf.scheduled_start_date) ||
    extractIsoDate(order?.scheduled_time) ||
    extractIsoDate(cf.raw_data?.scheduled_time) ||
    extractIsoDate(order?.special_instructions) ||
    null
  );
}

function cleanPhone(raw: unknown): string {
  const s = String(raw || "").trim();
  if (!s) return "";
  if (s.includes("@")) return s;
  return s.replace(/\D/g, "");
}

function buildFallbackDriverMessage(order: any, customerPhone: string, scheduledText: string): string {
  const cf = order?.custom_fields || {};
  const isRent = String(order?.service_type || "").toLowerCase().includes("rent");
  const vehicle = cf.assigned_vehicle_number || order?.vehicle_type || "Vehicle";
  const fare = formatLKR(order?.total_fare);
  const pickup = order?.pickup_address || "N/A";
  const dropoff = order?.dropoff_address || "N/A";

  if (isRent) {
    return `🚗 *CENTRAL CAB - RENT A CAR BOOKING CONFIRMED*\n━━━━━━━━━━━━━━━━━━━━\n🆔 *Order Code:* #${order.order_code}\n👤 *Customer:* ${order.customer_name || "Customer"}\n📱 *Customer Contact:* ${customerPhone || "N/A"}\n📍 *Handover Location:*\n${pickup}\n🚗 *Vehicle Assigned:* ${vehicle}\n⏱️ *Rental Period:* ${cf.raw_data?.rent_duration || (cf.rent_days ? `${cf.rent_days} Day(s)` : "1 Day")}\n💰 *Agreed Fare:* ${fare}\n━━━━━━━━━━━━━━━━━━━━\n📌 Please contact the customer directly to confirm vehicle handover details.`;
  }

  return `🚖 *CENTRAL CAB - HIRE ASSIGNED TO YOU*\n━━━━━━━━━━━━━━━━━━━━\n🆔 *Order Code:* #${order.order_code}\n👤 *Customer:* ${order.customer_name || "Customer"}\n📱 *Customer Phone:* ${customerPhone || "N/A"}\n📍 *Pickup Location:*\n${pickup}\n🏁 *Drop-off Location:*\n${dropoff}\n📅 *Trip Time:* ${scheduledText}\n🛣️ *Distance:* ${order.distance_km ?? 0} KM\n💰 *Total Trip Fare:* ${fare}\n🚗 *Vehicle:* ${vehicle}\n━━━━━━━━━━━━━━━━━━━━\n📌 Please contact the customer immediately and proceed for pickup. Have a safe journey!`;
}

function buildFallbackCustomerMessage(order: any, driverPhone: string, scheduledText: string): string {
  const cf = order?.custom_fields || {};
  const isRent = String(order?.service_type || "").toLowerCase().includes("rent");
  const driverName = cf.assigned_driver_name || "Assigned Driver";
  const vehicleNum = cf.assigned_vehicle_number || "Assigned";
  const vehicle = order?.vehicle_type || "Vehicle";
  const fare = formatLKR(order?.total_fare);
  const pickup = order?.pickup_address || "N/A";
  const dropoff = order?.dropoff_address || "N/A";

  if (isRent) {
    return `✅ *Central Cab - Rent a Car Confirmed!*\n━━━━━━━━━━━━━━━━━━━━\n🆔 *Order Code:* #${order.order_code}\n🚗 *Vehicle:* ${vehicle}\n👤 *Owner / Agent:* ${driverName}\n📞 *Contact Number:* ${driverPhone || "N/A"}\n🔢 *Vehicle Details:* ${vehicleNum}\n📍 *Handover Location:*\n${pickup}\n💰 *Total Fare:* ${fare}\n━━━━━━━━━━━━━━━━━━━━\nVehicle owner has been assigned and will contact you shortly.\nThank you for choosing Central Cabs!`;
  }

  return `✅ *Central Cab - Ride Confirmed!*\n━━━━━━━━━━━━━━━━━━━━\n🆔 *Order Code:* #${order.order_code}\n🚗 *Vehicle:* ${vehicle}\n👨‍✈️ *Driver Name:* ${driverName}\n📞 *Driver Contact:* ${driverPhone || "N/A"}\n🔢 *Vehicle Number:* ${vehicleNum}\n📍 *Pickup:* ${pickup}\n🏁 *Drop-off:* ${dropoff}\n📅 *Trip Time:* ${scheduledText}\n💰 *Trip Fare:* ${fare}\n━━━━━━━━━━━━━━━━━━━━\nDriver has been assigned and will arrive promptly.\nThank you for choosing Central Cabs!`;
}

function resolveAdminPhones(order: any, sysSettings: any): string[] {
  const svc = String(order?.service_type || "").toLowerCase();
  const phones: string[] = [];

  if (svc.includes("rent") && sysSettings?.rent_admin_number) {
    phones.push(String(sysSettings.rent_admin_number));
  } else if (svc.includes("driver") && sysSettings?.driver_hire_admin_number) {
    phones.push(String(sysSettings.driver_hire_admin_number));
  } else if (sysSettings?.hire_admin_number) {
    phones.push(String(sysSettings.hire_admin_number));
  }

  if (phones.length === 0) {
    if (sysSettings?.admin_whatsapp_number) phones.push(String(sysSettings.admin_whatsapp_number));
    if (sysSettings?.admin_phone) phones.push(String(sysSettings.admin_phone));
    if (Array.isArray(sysSettings?.admin_whatsapp_numbers)) {
      for (const n of sysSettings.admin_whatsapp_numbers) {
        if (n) phones.push(String(n));
      }
    }
  }

  const seen = new Set<string>();
  const result: string[] = [];
  for (const p of phones) {
    const cleaned = cleanPhone(p);
    if (cleaned && !seen.has(cleaned)) {
      seen.add(cleaned);
      result.push(cleaned);
    }
  }
  return result;
}

serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
  const supabaseServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const supabase = createClient(supabaseUrl, supabaseServiceKey, {
    db: { schema: "central_cab" },
  });

  let triggerSource = "cron";
  let dryRun = false;
  let daysAhead = 2;
  let explicitTargetDate = "";

  try {
    const body = await req.json();
    if (body?.trigger) triggerSource = String(body.trigger);
    if (body?.dryRun === true) dryRun = true;
    if (Number.isFinite(Number(body?.daysAhead)) && Number(body.daysAhead) >= 0) {
      daysAhead = Number(body.daysAhead);
    }
    if (typeof body?.targetDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(body.targetDate.trim())) {
      explicitTargetDate = body.targetDate.trim();
    }
  } catch {
    // Empty body for plain cron trigger
  }

  const targetDate = explicitTargetDate || getColomboDatePlusDays(daysAhead);
  console.log(
    `[send-trip-reminders-central_cab] Triggered by: ${triggerSource} | targetDate=${targetDate} | dryRun=${dryRun}`
  );

  // Fetch all non-cancelled, non-completed orders with a potential scheduled date
  const { data: orders, error: ordersErr } = await supabase
    .from("orders")
    .select("*")
    .not("status", "in", "(cancelled,completed)")
    .order("updated_at", { ascending: false })
    .limit(500);

  if (ordersErr) {
    console.error("[send-trip-reminders-central_cab] Orders fetch error:", ordersErr);
    return new Response(JSON.stringify({ error: ordersErr.message }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  // Cache cab_system_settings & session_api_key per user_id
  const settingsCache = new Map<string, any>();
  const sessionCache = new Map<string, string | undefined>();

  async function getUserSettings(userId: string) {
    if (settingsCache.has(userId)) return settingsCache.get(userId);
    const { data } = await supabase
      .from("settings")
      .select("value")
      .eq("user_id", userId)
      .eq("key", "cab_system_settings")
      .order("updated_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    let val = data?.value || null;
    if (!val) {
      // Fallback: pick latest configured cab_system_settings row that has an admin number
      const { data: fallbackRows } = await supabase
        .from("settings")
        .select("value")
        .eq("key", "cab_system_settings")
        .order("updated_at", { ascending: false })
        .limit(10);
      val =
        (fallbackRows || [])
          .map((r: any) => r.value)
          .find((v: any) => v?.admin_whatsapp_number || v?.hire_admin_number || v?.admin_phone) || {};
    }
    settingsCache.set(userId, val);
    return val;
  }

  async function getSessionKey(userId: string): Promise<string | undefined> {
    if (sessionCache.has(userId)) return sessionCache.get(userId);
    const { data } = await supabase
      .from("user_wsender_sessions")
      .select("session_api_key")
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    const key = data?.session_api_key || undefined;
    sessionCache.set(userId, key);
    return key;
  }

  async function sendWhatsApp(to: string, message: string, sessionApiKey?: string): Promise<boolean> {
    if (!to || !message) return false;
    try {
      const res = await fetch(`${supabaseUrl}/functions/v1/send-whatsapp-central_cab`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${supabaseServiceKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ to, message, sessionApiKey }),
      });
      if (!res.ok) {
        console.warn(`[send-trip-reminders-central_cab] Send failed to ${to} [${res.status}]:`, (await res.text()).slice(0, 200));
        return false;
      }
      return true;
    } catch (err) {
      console.warn(`[send-trip-reminders-central_cab] Send exception to ${to}:`, err);
      return false;
    }
  }

  const results: Array<Record<string, unknown>> = [];
  let sentMsgCount = 0;

  for (const order of orders || []) {
    const cf = order?.custom_fields || {};

    // Skip if 2-day reminder already sent for this order
    if (cf.reminder_2day_sent_at) continue;

    const tripStartDate = extractTripStartDate(order);
    if (!tripStartDate || tripStartDate !== targetDate) continue;

    const driverPhone = cleanPhone(cf.assigned_driver_phone);
    const hasDriver = Boolean(driverPhone);
    const statusLower = String(order.status || "").toLowerCase();

    // For unassigned orders, only remind Admin if order is confirmed/assigned or already sent to customer
    const isActiveUnassigned =
      statusLower === "confirmed" ||
      statusLower === "assigned" ||
      Boolean(cf.saved_and_sent_to_customer) ||
      Boolean(cf.customer_confirmed_ok);

    if (!hasDriver && !isActiveUnassigned) {
      continue;
    }

    const customerPhone = cleanPhone(order.whatsapp_phone || order.customer_phone);
    const scheduledText =
      order.scheduled_time ||
      (cf.scheduled_start_date
        ? `${cf.scheduled_start_date}${cf.scheduled_clock_time ? ` at ${cf.scheduled_clock_time}` : ""}`
        : targetDate);

    const sysSettings = await getUserSettings(order.user_id);
    const sessionApiKey = await getSessionKey(order.user_id);
    const adminPhones = resolveAdminPhones(order, sysSettings);

    if (hasDriver) {
      // Case A: Driver Assigned -> Remind Customer (with original msg), Driver (with original msg), and Admin
      const baseCustomerMsg =
        typeof cf.assigned_customer_message === "string" && cf.assigned_customer_message.trim()
          ? cf.assigned_customer_message.trim()
          : buildFallbackCustomerMessage(order, driverPhone, scheduledText);

      const baseDriverMsg =
        typeof cf.assigned_driver_message === "string" && cf.assigned_driver_message.trim()
          ? cf.assigned_driver_message.trim()
          : buildFallbackDriverMessage(order, customerPhone, scheduledText);

      const customerReminder = `⏰ *ගමන් මතක් කිරීම — දින 2කින් (2-Day Trip Reminder)*\n━━━━━━━━━━━━━━━━━━━━\nඔබගේ වෙන්කරවා ගත් ගමන තව *දින 2කින්* (${targetDate}) පැවැත්වෙන බව කාරුණිකව මතක් කරමු! 🙏\n\n${baseCustomerMsg}`;

      const driverReminder = `⏰ *හයර් මතක් කිරීම — දින 2කින් (2-Day Hire Reminder)*\n━━━━━━━━━━━━━━━━━━━━\nඔබට වෙන්කළ මෙම හයර් එක තව *දින 2කින්* (${targetDate}) පැවැත්වෙන බව මතක් කරමු! 🚖\n\n${baseDriverMsg}`;

      const driverName = cf.assigned_driver_name || "Assigned Driver";
      const vehicleLabel = cf.assigned_vehicle_number
        ? `${order.vehicle_type || "Vehicle"} (${cf.assigned_vehicle_number})`
        : order.vehicle_type || "Vehicle";

      const adminReminder = `⏰ *2-Day Trip Reminder — #${order.order_code}*\n━━━━━━━━━━━━━━━━━━━━\n📅 *Trip Date/Time:* ${scheduledText}\n👤 *Customer:* ${order.customer_name || "Customer"} (${customerPhone || "N/A"})\n👨‍✈️ *Driver:* ${driverName} (${driverPhone})\n🚗 *Vehicle:* ${vehicleLabel}\n📍 *Pickup:* ${order.pickup_address || "N/A"}\n🏁 *Drop-off:* ${order.dropoff_address || "N/A"}\n💰 *Fare:* ${formatLKR(order.total_fare)}\n━━━━━━━━━━━━━━━━━━━━\n✅ Customer & Driver 2-day reminder messages (with original confirmation details) have been sent automatically.`;

      if (dryRun) {
        results.push({
          order_code: order.order_code,
          mode: "assigned_3way",
          trip_date: tripStartDate,
          status: order.status,
          customerPhone,
          driverPhone,
          adminPhones,
          usedSavedMessages: Boolean(cf.assigned_customer_message && cf.assigned_driver_message),
        });
        continue;
      }

      let customerSent = false;
      let driverSent = false;
      let adminSent = false;

      if (customerPhone) {
        if (sentMsgCount > 0) await new Promise((r) => setTimeout(r, SEND_DELAY_MS));
        customerSent = await sendWhatsApp(customerPhone, customerReminder, sessionApiKey);
        sentMsgCount++;
        if (customerSent) {
          await supabase.from("conversations").insert({
            user_id: order.user_id,
            phone_number: customerPhone,
            message: customerReminder,
            direction: "outbound",
            message_type: "text",
            metadata: { type: "trip_reminder_2day", orderCode: order.order_code },
          });
        }
      }

      if (driverPhone) {
        if (sentMsgCount > 0) await new Promise((r) => setTimeout(r, SEND_DELAY_MS));
        driverSent = await sendWhatsApp(driverPhone, driverReminder, sessionApiKey);
        sentMsgCount++;
      }

      for (const adminPhone of adminPhones) {
        if (sentMsgCount > 0) await new Promise((r) => setTimeout(r, SEND_DELAY_MS));
        const ok = await sendWhatsApp(adminPhone, adminReminder, sessionApiKey);
        if (ok) adminSent = true;
        sentMsgCount++;
      }

      if (customerSent || driverSent || adminSent) {
        const nowIso = new Date().toISOString();
        await supabase
          .from("orders")
          .update({
            custom_fields: {
              ...cf,
              reminder_2day_sent_at: nowIso,
              reminder_2day_target_date: targetDate,
              reminder_2day_type: "assigned_3way",
              reminder_2day_delivery: { customerSent, driverSent, adminSent },
            },
            updated_at: nowIso,
          })
          .eq("id", order.id);
      }

      results.push({
        order_code: order.order_code,
        mode: "assigned_3way",
        trip_date: tripStartDate,
        customerSent,
        driverSent,
        adminSent,
      });
    } else {
      // Case B: Driver NOT Assigned yet -> Remind Admin ONLY
      const adminUnassignedReminder = `⚠️ *2-Day Reminder — Driver Not Assigned Yet! (#${order.order_code})*\n━━━━━━━━━━━━━━━━━━━━\n📅 *Trip Date/Time:* ${scheduledText}\n📌 *Order Status:* ${order.status}\n👤 *Customer:* ${order.customer_name || "Customer"} (${customerPhone || "N/A"})\n🚗 *Vehicle:* ${order.vehicle_type || "N/A"}\n📍 *Pickup:* ${order.pickup_address || "N/A"}\n🏁 *Drop-off:* ${order.dropoff_address || "N/A"}\n💰 *Fare:* ${formatLKR(order.total_fare)}\n━━━━━━━━━━━━━━━━━━━━\n🚨 මෙම ගමනට තව *දින 2යි* (${targetDate}) — තවම රියදුරෙකු Assign කර නැත! කරුණාකර ඉක්මනින් රියදුරෙකු Assign කරන්න.`;

      if (dryRun) {
        results.push({
          order_code: order.order_code,
          mode: "unassigned_admin_only",
          trip_date: tripStartDate,
          status: order.status,
          customerPhone,
          adminPhones,
        });
        continue;
      }

      let adminSent = false;
      for (const adminPhone of adminPhones) {
        if (sentMsgCount > 0) await new Promise((r) => setTimeout(r, SEND_DELAY_MS));
        const ok = await sendWhatsApp(adminPhone, adminUnassignedReminder, sessionApiKey);
        if (ok) adminSent = true;
        sentMsgCount++;
      }

      if (adminSent) {
        const nowIso = new Date().toISOString();
        await supabase
          .from("orders")
          .update({
            custom_fields: {
              ...cf,
              reminder_2day_sent_at: nowIso,
              reminder_2day_target_date: targetDate,
              reminder_2day_type: "unassigned_admin_only",
              reminder_2day_delivery: { adminSent },
            },
            updated_at: nowIso,
          })
          .eq("id", order.id);
      }

      results.push({
        order_code: order.order_code,
        mode: "unassigned_admin_only",
        trip_date: tripStartDate,
        adminSent,
      });
    }
  }

  console.log(
    `[send-trip-reminders-central_cab] Done. targetDate=${targetDate}, dryRun=${dryRun}, matched=${results.length}`
  );

  return new Response(
    JSON.stringify({
      success: true,
      targetDate,
      dryRun,
      matched: results.length,
      results,
    }),
    {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    }
  );
});
