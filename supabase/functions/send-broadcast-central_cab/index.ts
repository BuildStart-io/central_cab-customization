import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

const DEFAULT_TTL_HOURS = 6;
const MAX_CHAIN_DEPTH = 5;
const MAX_ATTEMPTS = 3;

function isClosingOrCancelNotice(messageText: string): boolean {
  const msg = String(messageText || "");
  return (
    msg.includes("This Hire is Assigned to a Driver") ||
    msg.includes("Order Cancelled") ||
    msg.includes("ඇණවුම අවලංගු කරන ලදී") ||
    msg.includes("Hire Assigned") ||
    msg.includes("වෙන්කිරීම සම්පූර්ණයි")
  );
}

serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
  const supabaseServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const ttlHours = Math.max(1, Number(Deno.env.get("BROADCAST_TTL_HOURS") || DEFAULT_TTL_HOURS));
  const supabase = createClient(supabaseUrl, supabaseServiceKey, {
    db: { schema: "central_cab" },
  });

  let triggerSource = "cron";
  let targetOrderCode = "";
  let chainDepth = 0;
  try {
    const body = await req.json();
    if (body?.trigger) triggerSource = String(body.trigger);
    if (body?.orderCode) targetOrderCode = String(body.orderCode).trim();
    if (Number.isFinite(Number(body?.chainDepth))) chainDepth = Number(body.chainDepth);
  } catch {
    // Body is empty for plain cron triggers
  }

  console.log(
    `[send-broadcast-central_cab] Triggered by: ${triggerSource}${targetOrderCode ? ` (order: ${targetOrderCode})` : ""} (depth: ${chainDepth}, ttl: ${ttlHours}h)`
  );

  const nowIso = new Date().toISOString();
  const ttlCutoffIso = new Date(Date.now() - ttlHours * 60 * 60 * 1000).toISOString();
  const staleProcessingCutoffIso = new Date(Date.now() - 2 * 60 * 1000).toISOString();
  const dedupeCutoffIso = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();

  // 0. Expire stale pending/processing rows older than TTL so old hires NEVER get re-sent days/weeks later
  try {
    const { data: expiredRows } = await supabase
      .from("order_broadcast_queue")
      .update({
        status: "expired",
        error_message: `Expired: older than ${ttlHours}h broadcast TTL`,
        updated_at: nowIso,
      })
      .in("status", ["pending", "processing"])
      .lt("created_at", ttlCutoffIso)
      .select("id");

    if (expiredRows && expiredRows.length > 0) {
      console.log(`[send-broadcast-central_cab] Expired ${expiredRows.length} stale queue item(s) older than ${ttlHours}h.`);
    }
  } catch (expErr) {
    console.warn("[send-broadcast-central_cab] TTL expiry sweep error:", expErr);
  }

  // 1. Recover fresh items stuck in 'processing' for more than 2 minutes (only within TTL and under max attempts)
  try {
    await supabase
      .from("order_broadcast_queue")
      .update({ status: "pending", updated_at: nowIso })
      .eq("status", "processing")
      .gte("created_at", ttlCutoffIso)
      .lt("attempts", MAX_ATTEMPTS)
      .lt("updated_at", staleProcessingCutoffIso);

    // Exhausted processing rows should be permanently marked failed
    await supabase
      .from("order_broadcast_queue")
      .update({
        status: "failed",
        error_message: "Failed: exceeded max retry attempts while processing",
        updated_at: nowIso,
      })
      .eq("status", "processing")
      .gte("attempts", MAX_ATTEMPTS)
      .lt("updated_at", staleProcessingCutoffIso);
  } catch (recErr) {
    console.warn("[send-broadcast-central_cab] Recovery error:", recErr);
  }

  // 2. Read delay from cab_system_settings
  let delaySec = 3;
  try {
    const { data: settingsRow } = await supabase
      .from("settings")
      .select("value")
      .eq("key", "cab_system_settings")
      .limit(1)
      .maybeSingle();

    if (settingsRow?.value?.broadcast_delay_seconds !== undefined) {
      delaySec = Math.max(1, Number(settingsRow.value.broadcast_delay_seconds));
    }
  } catch (setErr) {
    console.warn("[send-broadcast-central_cab] Settings lookup error:", setErr);
  }

  // Calculate safe batch size to finish comfortably under 50 seconds (well within the 150s limit)
  const batchSize = Math.min(15, Math.max(4, Math.floor(45 / delaySec)));

  // 3. Fetch ONLY fresh 'pending' records (never re-fetch 'failed' rows automatically)
  let query = supabase
    .from("order_broadcast_queue")
    .select("*")
    .eq("status", "pending")
    .gte("created_at", ttlCutoffIso)
    .lt("attempts", MAX_ATTEMPTS);

  // Respect targetOrderCode when triggered for a specific order so unrelated queued rows aren't accidentally flushed
  if (targetOrderCode) {
    query = query.eq("order_code", targetOrderCode);
  }

  const { data: pendingItems, error: fetchErr } = await query
    .order("created_at", { ascending: true })
    .limit(batchSize);

  if (fetchErr) {
    console.error("[send-broadcast-central_cab] Fetch error:", fetchErr);
    return new Response(JSON.stringify({ error: fetchErr.message }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  if (!pendingItems || pendingItems.length === 0) {
    return new Response(JSON.stringify({ success: true, processed: 0, message: "No pending broadcasts" }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  console.log(`[send-broadcast-central_cab] Claiming batch of ${pendingItems.length} items (delay: ${delaySec}s)`);

  let sentCount = 0;
  let failCount = 0;
  let skippedCount = 0;

  for (let i = 0; i < pendingItems.length; i++) {
    const item = pendingItems[i];
    const newAttempts = (item.attempts || 0) + 1;
    const itemMaxAttempts = item.max_attempts || MAX_ATTEMPTS;

    // Atomically claim the item so concurrent runs don't duplicate
    const { data: claimed, error: claimErr } = await supabase
      .from("order_broadcast_queue")
      .update({
        status: "processing",
        attempts: newAttempts,
        updated_at: new Date().toISOString(),
      })
      .eq("id", item.id)
      .eq("status", "pending")
      .select()
      .maybeSingle();

    if (claimErr || !claimed) {
      continue;
    }

    const isNotice = isClosingOrCancelNotice(item.message_text || "");

    // Verify underlying order status (and check for attached voice note)
    let orderVoiceUrl: string | null = null;
    try {
      const { data: orderRow } = await supabase
        .from("orders")
        .select("status, assigned_voice_url")
        .eq("order_code", item.order_code)
        .maybeSingle();

      if (orderRow?.assigned_voice_url) {
        orderVoiceUrl = String(orderRow.assigned_voice_url);
      }

      const orderStatus = String(orderRow?.status || "").toLowerCase();
      const closedStatuses = ["cancelled", "assigned", "completed", "closed", "delivered"];

      if (orderRow && !isNotice && closedStatuses.includes(orderStatus)) {
        console.log(
          `[send-broadcast-central_cab] Skipping new-hire broadcast for ${orderStatus} order ${item.order_code}`
        );
        await supabase
          .from("order_broadcast_queue")
          .update({
            status: "cancelled",
            error_message: `Skipped: order already ${orderStatus}`,
            updated_at: new Date().toISOString(),
          })
          .eq("id", item.id);
        skippedCount++;
        continue;
      }
    } catch (checkErr) {
      console.warn(`[send-broadcast-central_cab] Error checking order status for ${item.order_code}:`, checkErr);
    }

    // Deduplicate guard: skip if exact same message was already sent to this group for this order in the last 24h
    try {
      const { data: dupRow } = await supabase
        .from("order_broadcast_queue")
        .select("id")
        .eq("order_code", item.order_code)
        .eq("group_chat_id", item.group_chat_id)
        .eq("message_text", item.message_text)
        .eq("status", "sent")
        .gte("sent_at", dedupeCutoffIso)
        .neq("id", item.id)
        .limit(1)
        .maybeSingle();

      if (dupRow?.id) {
        console.log(
          `[send-broadcast-central_cab] Skipping duplicate broadcast for order ${item.order_code} -> ${item.group_name}`
        );
        await supabase
          .from("order_broadcast_queue")
          .update({
            status: "cancelled",
            error_message: "Skipped: duplicate message already sent in last 24h",
            updated_at: new Date().toISOString(),
          })
          .eq("id", item.id);
        skippedCount++;
        continue;
      }
    } catch (dupErr) {
      console.warn(`[send-broadcast-central_cab] Dedupe check warning for ${item.order_code}:`, dupErr);
    }

    if (i > 0 && delaySec > 0) {
      await new Promise((resolve) => setTimeout(resolve, delaySec * 1000));
    }

    console.log(
      `[send-broadcast-central_cab] Forwarding order ${item.order_code} to group: ${item.group_name} (${item.group_chat_id})`
    );

    try {
      const gRes = await fetch(`${supabaseUrl}/functions/v1/send-whatsapp-central_cab`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${supabaseServiceKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          to: item.group_chat_id,
          message: item.message_text,
          sessionApiKey: item.session_api_key,
        }),
      });

      const resText = await gRes.text();

      if (gRes.ok || gRes.status === 200 || gRes.status === 201) {
        // If this is a driver-assigned notice and the order has a saved voice note, forward the voice note too
        if (orderVoiceUrl && item.message_text?.includes("This Hire is Assigned to a Driver")) {
          try {
            const vRes = await fetch(`${supabaseUrl}/functions/v1/send-whatsapp-central_cab`, {
              method: "POST",
              headers: {
                Authorization: `Bearer ${supabaseServiceKey}`,
                "Content-Type": "application/json",
              },
              body: JSON.stringify({
                to: item.group_chat_id,
                mediaUrl: orderVoiceUrl,
                mediaType: "audio",
                sessionApiKey: item.session_api_key,
              }),
            });
            if (!vRes.ok) {
              console.warn(
                `[send-broadcast-central_cab] Voice forward warning for ${item.order_code} -> ${item.group_name}: ${await vRes.text()}`
              );
            }
          } catch (voiceErr) {
            console.warn(`[send-broadcast-central_cab] Voice forward error for ${item.order_code}:`, voiceErr);
          }
        }

        sentCount++;
        await supabase
          .from("order_broadcast_queue")
          .update({
            status: "sent",
            sent_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
          })
          .eq("id", item.id);

        // Update central_cab.orders.broadcasted_groups
        try {
          const { data: existingOrder } = await supabase
            .from("orders")
            .select("broadcasted_groups")
            .eq("order_code", item.order_code)
            .maybeSingle();

          const currentGroups = Array.isArray(existingOrder?.broadcasted_groups)
            ? [...existingOrder.broadcasted_groups]
            : [];

          currentGroups.push({
            name: item.group_name,
            chat_id: item.group_chat_id,
            sent_at: new Date().toISOString(),
          });

          await supabase
            .from("orders")
            .update({
              broadcasted_groups: currentGroups,
              updated_at: new Date().toISOString(),
            })
            .eq("order_code", item.order_code);
        } catch (upErr) {
          console.warn(
            `[send-broadcast-central_cab] Failed to update orders.broadcasted_groups for ${item.order_code}:`,
            upErr
          );
        }
      } else {
        failCount++;
        console.error(
          `[send-broadcast-central_cab] Group dispatch ${item.group_name} (${item.group_chat_id}) failed: status ${gRes.status} - ${resText.slice(0, 150)}`
        );
        const isExhausted = newAttempts >= itemMaxAttempts;
        await supabase
          .from("order_broadcast_queue")
          .update({
            status: isExhausted ? "failed" : "pending",
            error_message: `HTTP ${gRes.status}: ${resText.slice(0, 300)}`,
            updated_at: new Date().toISOString(),
          })
          .eq("id", item.id);
      }
    } catch (err: any) {
      failCount++;
      console.error(
        `[send-broadcast-central_cab] Group dispatch ${item.group_name} (${item.group_chat_id}) exception:`,
        err
      );
      const isExhausted = newAttempts >= itemMaxAttempts;
      await supabase
        .from("order_broadcast_queue")
        .update({
          status: isExhausted ? "failed" : "pending",
          error_message: err?.message || String(err),
          updated_at: new Date().toISOString(),
        })
        .eq("id", item.id);
    }
  }

  // 4. Self-chain if more fresh pending items remain (so broadcasts to 15+ groups drain right away instead of sitting for days)
  if (chainDepth < MAX_CHAIN_DEPTH) {
    try {
      let remQuery = supabase
        .from("order_broadcast_queue")
        .select("id", { count: "exact", head: true })
        .eq("status", "pending")
        .gte("created_at", ttlCutoffIso)
        .lt("attempts", MAX_ATTEMPTS);

      if (targetOrderCode) {
        remQuery = remQuery.eq("order_code", targetOrderCode);
      }

      const { count: remainingCount } = await remQuery;
      if ((remainingCount || 0) > 0) {
        console.log(
          `[send-broadcast-central_cab] ${remainingCount} fresh pending item(s) remain — chaining next batch (depth ${chainDepth + 1})`
        );
        // Fire-and-forget next batch
        fetch(`${supabaseUrl}/functions/v1/send-broadcast-central_cab`, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${supabaseServiceKey}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            trigger: "self_chain",
            orderCode: targetOrderCode || undefined,
            chainDepth: chainDepth + 1,
          }),
        }).catch((chainErr) =>
          console.warn("[send-broadcast-central_cab] Self-chain trigger warning:", chainErr)
        );
      }
    } catch (remErr) {
      console.warn("[send-broadcast-central_cab] Remaining queue check warning:", remErr);
    }
  }

  return new Response(
    JSON.stringify({
      success: true,
      processed: pendingItems.length,
      sent: sentCount,
      failed: failCount,
      skipped: skippedCount,
    }),
    {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    }
  );
});
