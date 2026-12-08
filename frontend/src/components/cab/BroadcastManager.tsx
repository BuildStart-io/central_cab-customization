import { useState, useEffect, useRef, useMemo } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { useToast } from "@/hooks/use-toast";
import { Card, CardContent, CardDescription, CardHeader, CardTitle, CardFooter } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Progress } from "@/components/ui/progress";
import {
  Users,
  Search,
  Send,
  Loader2,
  RefreshCw,
  CheckCircle2,
  XCircle,
  Clock,
  Check,
  X,
  Radio,
  Image as ImageIcon,
  AlertTriangle,
  Upload,
} from "lucide-react";
import OrderBroadcastStatusModal from "./OrderBroadcastStatusModal";

export interface SimpleGroup {
  id: string;
  name: string;
  chat_id: string;
}

export interface BroadcastLog {
  id: string;
  name: string;
  status: "pending" | "sending" | "sent" | "failed";
  error?: string;
}

export default function BroadcastManager() {
  const { user } = useAuth();
  const { toast } = useToast();

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [allGroups, setAllGroups] = useState<SimpleGroup[]>([]);
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedGroupIds, setSelectedGroupIds] = useState<Set<string>>(new Set());

  // Message State
  const [messageText, setMessageText] = useState("");
  const [broadcastNote, setBroadcastNote] = useState("");
  const [monitorOrderCode, setMonitorOrderCode] = useState("");
  const [showOrderMonitor, setShowOrderMonitor] = useState(false);
  const [mediaUrl, setMediaUrl] = useState("");
  const [imageError, setImageError] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [delaySeconds, setDelaySeconds] = useState(3);
  const [sessionApiKey, setSessionApiKey] = useState("");

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 15 * 1024 * 1024) {
      toast({
        title: "File Too Large",
        description: "Please choose an image or media under 15MB.",
        variant: "destructive",
      });
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        setMediaUrl(reader.result);
        setImageError(false);
        toast({
          title: "Image Attached",
          description: `Loaded ${file.name} successfully.`,
        });
      }
    };
    reader.readAsDataURL(file);
  };

  // Sending progress state
  const [isBroadcasting, setIsBroadcasting] = useState(false);
  const [broadcastProgress, setBroadcastProgress] = useState(0);
  const [sendingLogs, setSendingLogs] = useState<BroadcastLog[]>([]);
  const abortRef = useRef(false);

  useEffect(() => {
    if (user) {
      loadGroups();
    }
  }, [user]);

  const loadGroups = async () => {
    try {
      setLoading(true);

      // 1. Fetch system settings
      const { data: settingsData } = await supabase
        .schema("central_cab")
        .from("settings")
        .select("value")
        .eq("key", "cab_system_settings")
        .maybeSingle();

      const groupsMap = new Map<string, SimpleGroup>();

      if (settingsData?.value) {
        const val = settingsData.value;
        const hire = Array.isArray(val.hire_driver_groups) ? val.hire_driver_groups : [];
        const rent = Array.isArray(val.rent_a_car_groups) ? val.rent_a_car_groups : [];
        const legacy = Array.isArray(val.target_driver_groups) ? val.target_driver_groups : [];
        const combined = [...hire, ...rent, ...legacy];

        combined.forEach((g: any) => {
          const cid = g.chat_id || g.id;
          if (cid && !groupsMap.has(cid)) {
            groupsMap.set(cid, {
              id: cid,
              name: g.name || "Driver Group",
              chat_id: cid,
            });
          }
        });

        if (val.broadcast_delay_seconds) {
          setDelaySeconds(Math.max(1, Number(val.broadcast_delay_seconds)));
        }
      }

      // 2. Fetch session API key
      try {
        const { data: userSessions } = await supabase
          .schema("central_cab")
          .from("user_wsender_sessions" as any)
          .select("session_id, session_api_key")
          .order("created_at", { ascending: false })
          .limit(1)
          .maybeSingle();
        if (userSessions) {
          setSessionApiKey(userSessions.session_api_key || userSessions.session_id || "");
        }
      } catch (sessErr) {
        console.warn("Could not query user_wsender_sessions:", sessErr);
      }

      // 3. Scan live phone groups from WAHA
      try {
        const { data: authSession } = await supabase.auth.getSession();
        const token = authSession?.session?.access_token || "";
        const sessParam = sessionApiKey ? `&sessionId=${encodeURIComponent(sessionApiKey)}` : "";

        const res = await fetch(
          `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/wsender-sessions-central_cab?action=list-groups${sessParam}&_t=${Date.now()}`,
          {
            headers: {
              Authorization: `Bearer ${token}`,
              apikey: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,
              "Content-Type": "application/json",
            },
          }
        );

        if (res.ok) {
          const result = await res.json();
          const rawList: any[] = Array.isArray(result?.data)
            ? result.data
            : result?.data && typeof result.data === "object"
              ? Object.values(result.data)
              : [];

          rawList.forEach((g: any) => {
            if (g.id) {
              const existing = groupsMap.get(g.id);
              if (existing) {
                if (g.name) existing.name = g.name;
              } else {
                groupsMap.set(g.id, {
                  id: g.id,
                  name: g.name || "WhatsApp Group",
                  chat_id: g.id,
                });
              }
            }
          });
        }
      } catch (wahaErr) {
        console.warn("Live WAHA groups fetch warning:", wahaErr);
      }

      const list = Array.from(groupsMap.values());
      setAllGroups(list);
    } catch (err) {
      console.error("Load groups error:", err);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  // Filter groups with live search query
  const filteredGroups = useMemo(() => {
    if (!searchQuery.trim()) return allGroups;
    const q = searchQuery.toLowerCase().trim();
    return allGroups.filter(
      (g) => g.name.toLowerCase().includes(q) || g.chat_id.toLowerCase().includes(q)
    );
  }, [allGroups, searchQuery]);

  // Toggle selection
  const handleToggleGroup = (id: string) => {
    setSelectedGroupIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleSelectAll = () => {
    if (selectedGroupIds.size === filteredGroups.length) {
      setSelectedGroupIds(new Set());
    } else {
      setSelectedGroupIds(new Set(filteredGroups.map((g) => g.id)));
    }
  };

  // Broadcast execution
  const handleStartBroadcast = async () => {
    if (!messageText.trim()) {
      toast({
        title: "Message Required",
        description: "Please enter the announcement message you wish to broadcast.",
        variant: "destructive",
      });
      return;
    }

    const targets = allGroups.filter((g) => selectedGroupIds.has(g.id));
    if (targets.length === 0) {
      toast({
        title: "No Groups Selected",
        description: "Please select at least one WhatsApp group from the list.",
        variant: "destructive",
      });
      return;
    }

    setIsBroadcasting(true);
    abortRef.current = false;
    setBroadcastProgress(0);

    const initialLogs: BroadcastLog[] = targets.map((t) => ({
      id: t.id,
      name: t.name,
      status: "pending",
    }));
    setSendingLogs(initialLogs);

    const { data: authSession } = await supabase.auth.getSession();
    const token = authSession?.session?.access_token || "";

    let sent = 0;
    let failed = 0;

    for (let i = 0; i < targets.length; i++) {
      if (abortRef.current) {
        toast({ title: "Broadcast Aborted" });
        break;
      }

      const grp = targets[i];

      // Update log to sending
      setSendingLogs((prev) =>
        prev.map((log) => (log.id === grp.id ? { ...log, status: "sending" } : log))
      );

      try {
        let finalMediaUrl = mediaUrl.trim();
        if (
          finalMediaUrl &&
          !finalMediaUrl.startsWith("http://") &&
          !finalMediaUrl.startsWith("https://") &&
          !finalMediaUrl.startsWith("data:")
        ) {
          if (finalMediaUrl.startsWith("//")) {
            finalMediaUrl = `https:${finalMediaUrl}`;
          } else {
            finalMediaUrl = `https://${finalMediaUrl}`;
          }
        }

        const finalBroadcastMsg = broadcastNote.trim()
          ? `${messageText.trim()}\n\n📝 *Note:* ${broadcastNote.trim()}`
          : messageText.trim();

        const payload: any = {
          to: grp.chat_id,
          message: finalBroadcastMsg,
          sessionApiKey: sessionApiKey || undefined,
        };
        if (finalMediaUrl) {
          payload.mediaUrl = finalMediaUrl;
        }

        const res = await fetch(
          `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/send-whatsapp-central_cab`,
          {
            method: "POST",
            headers: {
              Authorization: `Bearer ${token}`,
              apikey: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,
              "Content-Type": "application/json",
            },
            body: JSON.stringify(payload),
          }
        );

        if (!res.ok) {
          const errText = await res.text();
          throw new Error(`Status ${res.status}: ${errText}`);
        }

        sent++;
        setSendingLogs((prev) =>
          prev.map((log) => (log.id === grp.id ? { ...log, status: "sent" } : log))
        );
      } catch (err: any) {
        failed++;
        console.error(`Failed to send to group ${grp.name}:`, err);
        setSendingLogs((prev) =>
          prev.map((log) =>
            log.id === grp.id ? { ...log, status: "failed", error: err.message } : log
          )
        );
      }

      const progressPercent = Math.round(((i + 1) / targets.length) * 100);
      setBroadcastProgress(progressPercent);

      // Anti-ban delay between groups
      if (i < targets.length - 1 && delaySeconds > 0 && !abortRef.current) {
        await new Promise((resolve) => setTimeout(resolve, delaySeconds * 1000));
      }
    }

    setIsBroadcasting(false);
    toast({
      title: "Broadcast Finished",
      description: `Sent to ${sent} groups (${failed} failed).`,
    });
  };

  const handleAbort = () => {
    abortRef.current = true;
    setIsBroadcasting(false);
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
        <div>
          <h2 className="text-xl font-bold tracking-tight flex items-center gap-2">
            <Radio className="h-5 w-5 text-primary" />
            WhatsApp Group Broadcast
          </h2>
          <p className="text-sm text-muted-foreground">
            Search and select driver groups, type your announcement, and send directly to all chosen groups.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5">
            <Input
              value={monitorOrderCode}
              onChange={(e) => setMonitorOrderCode(e.target.value)}
              placeholder="Order ID (e.g. Hir 023)"
              className="h-8 w-40 text-xs bg-background"
            />
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={async () => {
                if (!monitorOrderCode.trim()) {
                  const { data: latestQ } = await supabase
                    .schema("central_cab")
                    .from("order_broadcast_queue")
                    .select("order_code")
                    .order("created_at", { ascending: false })
                    .limit(1)
                    .maybeSingle();
                  if (latestQ?.order_code) {
                    setMonitorOrderCode(latestQ.order_code);
                    setShowOrderMonitor(true);
                    return;
                  }
                  toast({
                    title: "Enter Order ID",
                    description: "Type an Order ID (e.g. Hir 023) to check live group broadcast status.",
                  });
                  return;
                }
                setShowOrderMonitor(true);
              }}
              className="h-8 gap-1.5 text-xs border-emerald-300 text-emerald-700 hover:bg-emerald-50"
            >
              <Radio className="h-3.5 w-3.5" />
              Live Broadcast Status
            </Button>
          </div>

          <Button
            onClick={() => {
              setRefreshing(true);
              loadGroups();
            }}
            variant="outline"
            size="sm"
            disabled={refreshing || loading}
            className="gap-1.5 text-xs h-8"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`} />
            Refresh Groups
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* =========================================================================
            LEFT COLUMN: GROUP SELECTION WITH INSTANT SEARCH (lg:col-span-5)
           ========================================================================= */}
        <Card className="lg:col-span-5 border shadow-sm flex flex-col justify-between">
          <CardHeader className="pb-3">
            <div className="flex items-center justify-between">
              <CardTitle className="text-base font-bold flex items-center gap-2">
                <Users className="h-4 w-4 text-primary" />
                Select Target Groups
              </CardTitle>
              <Badge variant="outline" className="text-xs font-semibold">
                {selectedGroupIds.size} of {allGroups.length} Selected
              </Badge>
            </div>
            <CardDescription className="text-xs">
              Check the groups you wish to send this message to.
            </CardDescription>

            {/* Instant Search Bar */}
            <div className="pt-2 relative">
              <Search className="h-4 w-4 absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search groups by name..."
                className="pl-8 text-xs h-8"
              />
              {searchQuery && (
                <button
                  onClick={() => setSearchQuery("")}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground text-xs"
                >
                  <X className="h-3 w-3" />
                </button>
              )}
            </div>

            {/* Select All Toggle */}
            <div className="flex items-center justify-between pt-1">
              <Button
                variant="ghost"
                size="sm"
                onClick={handleSelectAll}
                className="h-7 text-xs px-2 text-primary font-semibold hover:bg-primary/10"
              >
                {selectedGroupIds.size === filteredGroups.length && filteredGroups.length > 0
                  ? "Deselect All Visible"
                  : "Select All Visible"}
              </Button>
              <span className="text-[11px] text-muted-foreground">
                Showing {filteredGroups.length} groups
              </span>
            </div>
          </CardHeader>

          <CardContent className="p-4 pt-0 space-y-2 max-h-[460px] overflow-y-auto">
            {loading ? (
              <div className="flex items-center justify-center py-12">
                <Loader2 className="h-6 w-6 animate-spin text-primary" />
              </div>
            ) : filteredGroups.length === 0 ? (
              <div className="text-center py-10 text-muted-foreground text-xs border border-dashed rounded-lg p-4">
                No groups found matching "{searchQuery}".
              </div>
            ) : (
              filteredGroups.map((grp) => {
                const isSelected = selectedGroupIds.has(grp.id);
                return (
                  <div
                    key={grp.id}
                    onClick={() => handleToggleGroup(grp.id)}
                    className={`flex items-center justify-between p-2.5 rounded-lg border cursor-pointer transition-all ${
                      isSelected
                        ? "bg-primary/[0.06] border-primary/40 ring-1 ring-primary/20 shadow-2xs"
                        : "bg-background hover:bg-muted/40 border-slate-200 dark:border-slate-800"
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0 pr-2">
                      <Checkbox
                        checked={isSelected}
                        onCheckedChange={() => handleToggleGroup(grp.id)}
                        onClick={(e) => e.stopPropagation()}
                      />
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-foreground truncate" title={grp.name}>
                          {grp.name}
                        </div>
                        <div className="text-[10px] text-muted-foreground font-mono truncate">
                          {grp.chat_id}
                        </div>
                      </div>
                    </div>

                    {isSelected && (
                      <Badge className="bg-primary/20 text-primary border-primary/30 text-[10px] shrink-0">
                        Selected
                      </Badge>
                    )}
                  </div>
                );
              })
            )}
          </CardContent>

          <CardFooter className="border-t p-3 bg-muted/20 flex justify-between items-center text-xs text-muted-foreground">
            <span>Anti-ban Delay:</span>
            <div className="flex items-center gap-1.5 font-semibold text-foreground">
              <Clock className="h-3.5 w-3.5 text-amber-600" />
              <span>{delaySeconds}s between messages</span>
            </div>
          </CardFooter>
        </Card>

        {/* =========================================================================
            RIGHT COLUMN: MESSAGE COMPOSER & PROGRESS (lg:col-span-7)
           ========================================================================= */}
        <div className="lg:col-span-7 space-y-4">
          <Card className="border shadow-sm">
            <CardHeader className="pb-3">
              <CardTitle className="text-base font-bold">Compose Message</CardTitle>
              <CardDescription className="text-xs">
                Write the message you want to broadcast. Supports emojis, formatting, and media links.
              </CardDescription>
            </CardHeader>

            <CardContent className="space-y-4">
              <div>
                <Label className="text-xs font-bold mb-1.5 block">Message Content *</Label>
                <Textarea
                  value={messageText}
                  onChange={(e) => setMessageText(e.target.value)}
                  placeholder="📢 Attention Drivers! Special hire available: From Kandy to Colombo..."
                  rows={8}
                  className="text-xs font-sans leading-relaxed resize-y"
                />
                <div className="flex justify-between text-[11px] text-muted-foreground mt-1">
                  <span>Formatting: *bold*, _italic_, ~strikethrough~</span>
                  <span>{messageText.length} characters</span>
                </div>
              </div>

              <div>
                <Label className="text-xs font-bold mb-1.5 block">📝 Note (Optional — Appends to bottom of message)</Label>
                <Input
                  value={broadcastNote}
                  onChange={(e) => setBroadcastNote(e.target.value)}
                  placeholder="Add an extra notice / note to show at the bottom of the hire message..."
                  className="h-8 text-xs bg-background"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <Label className="text-xs font-bold flex items-center gap-1.5">
                    <ImageIcon className="h-3.5 w-3.5" />
                    Optional Media Image / Document
                  </Label>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-6 text-[11px] gap-1 px-2"
                    onClick={() => fileInputRef.current?.click()}
                  >
                    <Upload className="h-3 w-3" />
                    Upload from Device
                  </Button>
                  <input
                    type="file"
                    ref={fileInputRef}
                    className="hidden"
                    accept="image/*,video/*,application/pdf"
                    onChange={handleFileUpload}
                  />
                </div>
                <div className="flex gap-2 items-center">
                  <Input
                    value={mediaUrl.startsWith("data:") ? "[Image uploaded from device]" : mediaUrl}
                    onChange={(e) => {
                      setMediaUrl(e.target.value);
                      setImageError(false);
                    }}
                    placeholder="https://example.com/banner.jpg"
                    className="text-xs h-8 font-mono flex-1"
                  />
                  {mediaUrl && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="h-8 px-2 text-xs text-muted-foreground hover:text-destructive"
                      onClick={() => {
                        setMediaUrl("");
                        setImageError(false);
                        if (fileInputRef.current) fileInputRef.current.value = "";
                      }}
                    >
                      <X className="h-3.5 w-3.5" />
                    </Button>
                  )}
                </div>

                {/* Live Image Preview */}
                {mediaUrl && (
                  <div className="mt-2 p-2 rounded-lg border bg-slate-50 dark:bg-slate-900/60">
                    {imageError ? (
                      <div className="text-[11px] text-amber-600 dark:text-amber-400 flex items-center gap-1.5 py-1">
                        <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                        <span>⚠️ Could not preview image. Make sure the link is a direct public image URL or use "Upload from Device".</span>
                      </div>
                    ) : (
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                          <span className="font-semibold text-emerald-600 dark:text-emerald-400 flex items-center gap-1">
                            <CheckCircle2 className="h-3 w-3" /> Image Ready for Broadcast
                          </span>
                        </div>
                        <img
                          src={mediaUrl}
                          alt="Broadcast Preview"
                          className="max-h-40 rounded border object-contain bg-white dark:bg-slate-950"
                          onError={() => setImageError(true)}
                          onLoad={() => setImageError(false)}
                        />
                      </div>
                    )}
                  </div>
                )}
                <p className="text-[10px] text-muted-foreground mt-1">
                  Supports JPG, PNG, WEBP, PDF, or direct device uploads. Leave blank for text-only broadcast.
                </p>
              </div>

              {/* Broadcast Progress Bar if sending */}
              {isBroadcasting && (
                <div className="p-3.5 rounded-xl border bg-slate-50 dark:bg-slate-900 space-y-2">
                  <div className="flex items-center justify-between text-xs font-bold">
                    <span className="flex items-center gap-1.5 text-primary">
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      Broadcasting to Selected Groups...
                    </span>
                    <span>{broadcastProgress}%</span>
                  </div>
                  <Progress value={broadcastProgress} className="h-2" />
                  <div className="flex justify-between items-center text-[11px] text-muted-foreground">
                    <span>Spacing: {delaySeconds}s per group</span>
                    <Button
                      onClick={handleAbort}
                      size="sm"
                      variant="destructive"
                      className="h-6 text-[10px] px-2"
                    >
                      Stop Broadcast
                    </Button>
                  </div>
                </div>
              )}

              {/* Real-time sending logs */}
              {sendingLogs.length > 0 && (
                <div className="p-3 rounded-xl border bg-background space-y-1.5 max-h-40 overflow-y-auto">
                  <div className="text-[11px] font-bold text-muted-foreground mb-1">
                    Broadcast Delivery Status:
                  </div>
                  {sendingLogs.map((log) => (
                    <div
                      key={log.id}
                      className="flex items-center justify-between text-xs py-1 border-b last:border-b-0 border-slate-100 dark:border-slate-800"
                    >
                      <span className="truncate max-w-[240px] font-medium">{log.name}</span>
                      {log.status === "pending" && (
                        <span className="text-[10px] text-muted-foreground italic">Waiting...</span>
                      )}
                      {log.status === "sending" && (
                        <span className="text-[10px] text-primary flex items-center gap-1 font-semibold">
                          <Loader2 className="h-3 w-3 animate-spin" /> Sending
                        </span>
                      )}
                      {log.status === "sent" && (
                        <span className="text-[10px] text-emerald-600 flex items-center gap-1 font-bold">
                          <CheckCircle2 className="h-3 w-3" /> Sent
                        </span>
                      )}
                      {log.status === "failed" && (
                        <span className="text-[10px] text-rose-600 flex items-center gap-1 font-bold">
                          <XCircle className="h-3 w-3" /> Failed
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </CardContent>

            <CardFooter className="border-t p-4 flex justify-between items-center">
              <div className="text-xs text-muted-foreground">
                Target: <strong className="text-foreground">{selectedGroupIds.size}</strong> group(s)
              </div>

              <Button
                onClick={handleStartBroadcast}
                disabled={isBroadcasting || selectedGroupIds.size === 0 || !messageText.trim()}
                className="gap-2 font-bold text-xs"
              >
                {isBroadcasting ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Sending Broadcast...
                  </>
                ) : (
                  <>
                    <Send className="h-4 w-4" />
                    Send Broadcast to {selectedGroupIds.size} Groups
                  </>
                )}
              </Button>
            </CardFooter>
          </Card>
        </div>
      </div>

      {/* Live Order Broadcast Queue Status Modal */}
      <OrderBroadcastStatusModal
        orderCode={monitorOrderCode.trim() || null}
        isOpen={showOrderMonitor}
        onClose={() => setShowOrderMonitor(false)}
      />
    </div>
  );
}
