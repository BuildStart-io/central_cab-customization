import React, { useEffect, useState, useCallback } from "react";
import { supabase } from "@/integrations/supabase/client";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  CheckCircle2,
  Clock,
  AlertCircle,
  RefreshCw,
  Loader2,
  Radio,
} from "lucide-react";

interface QueueRow {
  id: string;
  order_code: string;
  group_name: string | null;
  group_chat_id: string;
  status: string;
  attempts: number;
  error_message: string | null;
  sent_at: string | null;
  created_at: string;
  updated_at: string;
}

interface OrderBroadcastStatusModalProps {
  orderCode: string | null;
  isOpen: boolean;
  onClose: () => void;
}

export default function OrderBroadcastStatusModal({
  orderCode,
  isOpen,
  onClose,
}: OrderBroadcastStatusModalProps) {
  const [rows, setRows] = useState<QueueRow[]>([]);
  const [loading, setLoading] = useState(false);

  const fetchQueue = useCallback(async (silent = false) => {
    if (!orderCode) return;
    if (!silent) setLoading(true);
    try {
      const { data, error } = await supabase
        .schema("central_cab")
        .from("order_broadcast_queue")
        .select(
          "id, order_code, group_name, group_chat_id, status, attempts, error_message, sent_at, created_at, updated_at"
        )
        .eq("order_code", orderCode)
        .order("created_at", { ascending: false })
        .limit(200);

      if (!error && Array.isArray(data)) {
        setRows(data as QueueRow[]);
      }
    } catch (err) {
      console.warn("OrderBroadcastStatusModal fetch error:", err);
    } finally {
      if (!silent) setLoading(false);
    }
  }, [orderCode]);

  useEffect(() => {
    if (!isOpen || !orderCode) return;
    fetchQueue(false);
  }, [isOpen, orderCode, fetchQueue]);

  // Auto-refresh every 3 seconds while any item is pending or processing
  useEffect(() => {
    if (!isOpen || !orderCode) return;
    const hasActive = rows.some(
      (r) => r.status === "pending" || r.status === "processing"
    );
    if (!hasActive && rows.length > 0) return;

    const timer = setInterval(() => {
      fetchQueue(true);
    }, 3000);
    return () => clearInterval(timer);
  }, [isOpen, orderCode, rows, fetchQueue]);

  const sentCount = rows.filter((r) => r.status === "sent").length;
  const pendingCount = rows.filter(
    (r) => r.status === "pending" || r.status === "processing"
  ).length;
  const failedCount = rows.filter((r) => r.status === "failed").length;
  const totalCount = rows.length;
  const progressPct =
    totalCount > 0 ? Math.round(((sentCount + failedCount) / totalCount) * 100) : 0;

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-2xl max-h-[85vh] flex flex-col p-0 gap-0 overflow-hidden">
        <DialogHeader className="p-4 border-b bg-slate-50 dark:bg-slate-900/60 shrink-0">
          <div className="flex items-center justify-between gap-2 pr-6">
            <div>
              <DialogTitle className="text-base font-bold flex items-center gap-2">
                <Radio className="h-4 w-4 text-emerald-600" />
                Live Broadcast Progress — #{orderCode}
              </DialogTitle>
              <DialogDescription className="text-xs mt-0.5">
                Auto-refreshes every 3s while messages are sending to driver groups.
              </DialogDescription>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => fetchQueue(false)}
              disabled={loading}
              className="h-8 gap-1.5 text-xs"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
              Refresh
            </Button>
          </div>
        </DialogHeader>

        <div className="p-4 space-y-3 overflow-y-auto flex-1">
          {/* Summary Stats */}
          <div className="grid grid-cols-4 gap-2 text-center">
            <div className="p-2 rounded-lg border bg-muted/30">
              <div className="text-[11px] text-muted-foreground font-medium">Total</div>
              <div className="text-base font-bold font-mono">{totalCount}</div>
            </div>
            <div className="p-2 rounded-lg border border-emerald-200 bg-emerald-50/70">
              <div className="text-[11px] text-emerald-700 font-medium">Sent ✅</div>
              <div className="text-base font-bold font-mono text-emerald-700">{sentCount}</div>
            </div>
            <div className="p-2 rounded-lg border border-amber-200 bg-amber-50/70">
              <div className="text-[11px] text-amber-700 font-medium">Sending ⏳</div>
              <div className="text-base font-bold font-mono text-amber-700">{pendingCount}</div>
            </div>
            <div className="p-2 rounded-lg border border-red-200 bg-red-50/70">
              <div className="text-[11px] text-red-700 font-medium">Failed ❌</div>
              <div className="text-base font-bold font-mono text-red-700">{failedCount}</div>
            </div>
          </div>

          {totalCount > 0 && (
            <div className="space-y-1">
              <div className="flex justify-between text-[11px] text-muted-foreground font-medium">
                <span>
                  {pendingCount > 0
                    ? `Sending in progress (${sentCount}/${totalCount} sent)...`
                    : "Dispatch completed"}
                </span>
                <span>{progressPct}%</span>
              </div>
              <div className="w-full h-2 bg-muted rounded-full overflow-hidden">
                <div
                  className="h-full bg-emerald-600 transition-all duration-300"
                  style={{ width: `${progressPct}%` }}
                />
              </div>
            </div>
          )}

          {/* Group List */}
          {loading && rows.length === 0 ? (
            <div className="py-10 flex items-center justify-center gap-2 text-xs text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" />
              Loading broadcast queue...
            </div>
          ) : rows.length === 0 ? (
            <div className="py-10 text-center text-xs text-muted-foreground border rounded-lg bg-muted/20">
              No broadcast queue records found for #{orderCode} yet.
            </div>
          ) : (
            <div className="border rounded-lg divide-y max-h-[45vh] overflow-y-auto">
              {rows.map((row) => {
                const isSent = row.status === "sent";
                const isFailed = row.status === "failed";
                const isProcessing = row.status === "processing";

                return (
                  <div
                    key={row.id}
                    className="p-2.5 flex items-center justify-between gap-3 text-xs hover:bg-muted/20"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="font-semibold truncate">
                        {row.group_name || row.group_chat_id}
                      </div>
                      {row.error_message && (
                        <div className="text-[11px] text-red-600 truncate mt-0.5" title={row.error_message}>
                          {row.error_message}
                        </div>
                      )}
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {row.sent_at && (
                        <span className="text-[11px] text-muted-foreground font-mono">
                          {new Date(row.sent_at).toLocaleTimeString([], {
                            hour: "2-digit",
                            minute: "2-digit",
                            second: "2-digit",
                          })}
                        </span>
                      )}
                      {isSent ? (
                        <Badge className="bg-emerald-100 text-emerald-800 hover:bg-emerald-100 border-emerald-200 gap-1 text-[11px]">
                          <CheckCircle2 className="h-3 w-3" />
                          Sent
                        </Badge>
                      ) : isFailed ? (
                        <Badge variant="destructive" className="gap-1 text-[11px]">
                          <AlertCircle className="h-3 w-3" />
                          Failed
                        </Badge>
                      ) : isProcessing ? (
                        <Badge className="bg-blue-100 text-blue-800 hover:bg-blue-100 border-blue-200 gap-1 text-[11px]">
                          <Loader2 className="h-3 w-3 animate-spin" />
                          Sending
                        </Badge>
                      ) : (
                        <Badge className="bg-amber-100 text-amber-800 hover:bg-amber-100 border-amber-200 gap-1 text-[11px]">
                          <Clock className="h-3 w-3" />
                          Pending
                        </Badge>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
