import { useState, useEffect } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { useToast } from "@/hooks/use-toast";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Badge } from "@/components/ui/badge";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  Loader2,
  Save,
  Smartphone,
  Users,
  Plus,
  Trash2,
  RefreshCw,
  Sparkles,
  Check,
  Car,
  Clock,
  Radio,
  X,
  Search,
  UserCheck,
  CheckCircle2,
  AlertCircle,
} from "lucide-react";

export interface DriverGroup {
  id: string;
  name: string;
  chat_id: string;
}

export type ServiceGroupType = "hire" | "rent_a_car" | "driver_hire";

export interface SystemSettingsConfig {
  admin_whatsapp_number: string;
  hire_admin_number?: string;
  rent_admin_number?: string;
  driver_hire_admin_number?: string;
  broadcast_delay_seconds: number;
  hire_driver_groups: DriverGroup[];
  rent_a_car_groups: DriverGroup[];
  driver_hire_groups?: DriverGroup[];
  target_driver_groups?: DriverGroup[];
}

export interface WahaGroup {
  id: string;
  name: string;
}

export default function CabSystemSettings() {
  const [adminPhone, setAdminPhone] = useState("");
  const [hireAdminPhone, setHireAdminPhone] = useState("");
  const [rentAdminPhone, setRentAdminPhone] = useState("");
  const [driverHireAdminPhone, setDriverHireAdminPhone] = useState("");
  const [broadcastDelay, setBroadcastDelay] = useState<number>(3);
  const [activeGroupTab, setActiveGroupTab] = useState<ServiceGroupType>("hire");

  // Group states for the 3 service tabs
  const [hireGroups, setHireGroups] = useState<DriverGroup[]>([]);
  const [rentCarGroups, setRentCarGroups] = useState<DriverGroup[]>([]);
  const [driverHireGroups, setDriverHireGroups] = useState<DriverGroup[]>([]);

  const [whatsappGroups, setWhatsappGroups] = useState<WahaGroup[]>([]);
  const [fetchingGroups, setFetchingGroups] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [groupSearchQuery, setGroupSearchQuery] = useState("");
  const [selectedConfiguredIds, setSelectedConfiguredIds] = useState<Set<string>>(new Set());
  const [confirmDialog, setConfirmDialog] = useState<{
    open: boolean;
    title: string;
    description: string;
    actionLabel: string;
    onConfirm: () => void;
  }>({
    open: false,
    title: "",
    description: "",
    actionLabel: "",
    onConfirm: () => {},
  });
  const { user } = useAuth();
  const { toast } = useToast();

  // Reset selected groups when changing service tab
  useEffect(() => {
    setSelectedConfiguredIds(new Set());
  }, [activeGroupTab]);

  useEffect(() => {
    if (user) {
      loadSystemSettings();
      fetchWhatsAppGroups(false);
    }
  }, [user]);

  const fetchWhatsAppGroups = async (showToast = true) => {
    try {
      setFetchingGroups(true);
      const { data: { session } } = await supabase.auth.getSession();
      const token = session?.access_token || "";

      let sessionIdParam = "";
      try {
        const { data: userSessions } = await supabase
          .from("user_wsender_sessions" as any)
          .select("session_id")
          .order("created_at", { ascending: false })
          .limit(1)
          .maybeSingle();
        if (userSessions?.session_id) {
          sessionIdParam = `&sessionId=${encodeURIComponent(userSessions.session_id)}`;
        }
      } catch (e) {
        console.warn("Could not query user_wsender_sessions:", e);
      }

      const res = await fetch(
        `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/wsender-sessions-central_cab?action=list-groups${sessionIdParam}&_t=${Date.now()}`,
        {
          headers: {
            Authorization: `Bearer ${token}`,
            apikey: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,
            "Content-Type": "application/json",
          },
        }
      );

      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || "Failed to fetch groups from WhatsApp");
      }

      const result = await res.json();
      const rawList: any[] = Array.isArray(result?.data)
        ? result.data
        : (result?.data && typeof result.data === "object" ? Object.values(result.data) : []);
      const list: WahaGroup[] = rawList
        .map((g: any) => {
          const idStr = typeof g?.id === "object"
            ? (g.id?._serialized || (g.id?.user && g.id?.server ? `${g.id.user}@${g.id.server}` : "") || "")
            : String(g?.id || "");
          const nameStr = typeof g?.name === "string" && g.name.trim()
            ? g.name.trim()
            : typeof g?.subject === "string" && g.subject.trim()
              ? g.subject.trim()
              : typeof g?.groupMetadata?.subject === "string" && g.groupMetadata.subject.trim()
                ? g.groupMetadata.subject.trim()
                : (idStr ? `Group (${idStr.replace("@g.us", "")})` : "WhatsApp Group");
          return {
            id: String(idStr),
            name: String(nameStr),
          };
        })
        .filter((g) => Boolean(g.id));

      setWhatsappGroups(list);

      if (showToast) {
        if (list.length === 0) {
          toast({
            title: "No WhatsApp Groups Found",
            description: "Connected WhatsApp has no active group chats, or session is not linked yet.",
          });
        } else {
          toast({
            title: "WhatsApp Groups Loaded",
            description: `Found ${list.length} group(s) from your connected WhatsApp account.`,
          });
        }
      }
    } catch (err: any) {
      console.warn("fetchWhatsAppGroups error:", err);
      if (showToast) {
        toast({
          title: "Could not load WhatsApp groups",
          description: err.message || "Please make sure your WhatsApp session is connected in the WhatsApp tab.",
          variant: "destructive",
        });
      }
    } finally {
      setFetchingGroups(false);
    }
  };

  const parseDriverGroups = (raw: any): DriverGroup[] => {
    if (!Array.isArray(raw)) return [];
    return raw.map((g: any, i: number) => ({
      id: String(g.id || `grp_${Date.now()}_${i}`),
      name: typeof g.name === "string" ? g.name : String(g.name || ""),
      chat_id: typeof g.chat_id === "object"
        ? String(g.chat_id?._serialized || "")
        : String(g.chat_id || ""),
    }));
  };

  const loadSystemSettings = async () => {
    try {
      setLoading(true);
      const { data, error } = await supabase
        .schema("central_cab")
        .from("settings")
        .select("value")
        .eq("user_id", user?.id)
        .eq("key", "cab_system_settings")
        .maybeSingle();

      if (error && error.code !== "PGRST116") {
        console.error("Failed to load cab system settings:", error);
      }

      if (data?.value) {
        const val = data.value;
        setAdminPhone(typeof val.admin_whatsapp_number === "string" ? val.admin_whatsapp_number : "");
        setHireAdminPhone(typeof val.hire_admin_number === "string" ? val.hire_admin_number : "");
        setRentAdminPhone(typeof val.rent_admin_number === "string" ? val.rent_admin_number : "");
        setDriverHireAdminPhone(typeof val.driver_hire_admin_number === "string" ? val.driver_hire_admin_number : "");
        setBroadcastDelay(Number(val.broadcast_delay_seconds) > 0 ? Number(val.broadcast_delay_seconds) : 3);

        const legacyGroups = parseDriverGroups(val.target_driver_groups);
        const parsedHire = parseDriverGroups(val.hire_driver_groups);
        const parsedRent = parseDriverGroups(val.rent_a_car_groups);
        const parsedDriverHire = parseDriverGroups(val.driver_hire_groups);

        setHireGroups(parsedHire.length > 0 ? parsedHire : legacyGroups);
        setRentCarGroups(parsedRent);
        setDriverHireGroups(parsedDriverHire);
      }
    } catch (err) {
      console.error("Load system settings error:", err);
    } finally {
      setLoading(false);
    }
  };

  const safeGenerateId = () => {
    if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
      try {
        return crypto.randomUUID();
      } catch {
        // Fallback
      }
    }
    return `grp_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;
  };

  // Helpers to get and set current active tab's groups
  const getCurrentGroups = (): DriverGroup[] => {
    if (activeGroupTab === "hire") return hireGroups;
    if (activeGroupTab === "rent_a_car") return rentCarGroups;
    return driverHireGroups;
  };

  const setCurrentGroups = (updater: (prev: DriverGroup[]) => DriverGroup[]) => {
    if (activeGroupTab === "hire") setHireGroups(updater);
    else if (activeGroupTab === "rent_a_car") setRentCarGroups(updater);
    else setDriverHireGroups(updater);
  };

  const getTabLabel = (tab: ServiceGroupType) => {
    switch (tab) {
      case "hire": return "Hire Drivers (Short & Long Distance)";
      case "rent_a_car": return "Rent a Car";
      case "driver_hire": return "Driver Hire";
    }
  };

  const handleAddGroup = () => {
    const serviceName =
      activeGroupTab === "hire"
        ? "Hire Driver"
        : activeGroupTab === "rent_a_car"
        ? "Rent a Car"
        : "Driver Hire";
    const current = getCurrentGroups();
    const newGroup: DriverGroup = {
      id: safeGenerateId(),
      name: `${serviceName} Group ${current.length + 1}`,
      chat_id: "",
    };
    setCurrentGroups((prev) => [...prev, newGroup]);
  };

  const handleRemoveGroup = (id: string) => {
    setCurrentGroups((prev) => prev.filter((g) => g.id !== id));
  };

  const handleGroupChange = (id: string, field: "name" | "chat_id", val: string) => {
    setCurrentGroups((prev) =>
      prev.map((g) => (g.id === id ? { ...g, [field]: val } : g))
    );
  };

  const handleAddDiscoveredGroup = (wg: WahaGroup) => {
    const current = getCurrentGroups();
    const alreadyExists = current.some((g) => g.chat_id === wg.id);
    if (alreadyExists) {
      toast({
        title: "Already Added",
        description: `"${wg.name || wg.id}" is already added to ${getTabLabel(activeGroupTab)}.`,
      });
      return;
    }
    const newGroup: DriverGroup = {
      id: safeGenerateId(),
      name: wg.name || `Group ${current.length + 1}`,
      chat_id: wg.id,
    };
    setCurrentGroups((prev) => [...prev, newGroup]);
    toast({
      title: "Group Added",
      description: `Added "${wg.name || wg.id}" to ${getTabLabel(activeGroupTab)}. Click "Save System Settings" to persist.`,
    });
  };

  const handleAddAllDiscoveredGroups = () => {
    const current = getCurrentGroups();
    const toAdd = whatsappGroups.filter(
      (wg) => wg && wg.id && !current.some((g) => g.chat_id === wg.id)
    );
    if (toAdd.length === 0) {
      toast({
        title: "All Groups Already Added",
        description: `All detected WhatsApp groups are already in ${getTabLabel(activeGroupTab)}.`,
      });
      return;
    }
    const newItems: DriverGroup[] = toAdd.map((wg, idx) => ({
      id: safeGenerateId() + `_${idx}`,
      name: wg.name || `Group ${current.length + idx + 1}`,
      chat_id: wg.id,
    }));
    setCurrentGroups((prev) => [...prev, ...newItems]);
    toast({
      title: "All Groups Added",
      description: `Added ${newItems.length} group(s) to ${getTabLabel(activeGroupTab)}. Click "Save System Settings" to persist.`,
    });
  };

  const handleRemoveDiscoveredGroup = (wg: WahaGroup) => {
    setCurrentGroups((prev) => prev.filter((g) => g.chat_id !== wg.id));
    toast({
      title: "Group Unselected",
      description: `Removed "${wg.name || wg.id}" from ${getTabLabel(activeGroupTab)}. Click "Save System Settings" to persist.`,
    });
  };

  const handleDeselectAllGroups = () => {
    const current = getCurrentGroups();
    if (current.length === 0) return;
    const count = current.length;
    setCurrentGroups(() => []);
    setSelectedConfiguredIds(new Set());
    toast({
      title: "All Groups Deselected",
      description: `Removed all ${count} group(s) from ${getTabLabel(activeGroupTab)}. Click "Save System Settings" to persist.`,
    });
  };

  const handleToggleConfiguredGroupSelection = (id: string) => {
    setSelectedConfiguredIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleSelectAllConfigured = (visibleGroups: DriverGroup[]) => {
    const visibleIds = visibleGroups.map((g) => g.id);
    const allSelected = visibleIds.length > 0 && visibleIds.every((id) => selectedConfiguredIds.has(id));
    if (allSelected) {
      setSelectedConfiguredIds((prev) => {
        const next = new Set(prev);
        visibleIds.forEach((id) => next.delete(id));
        return next;
      });
    } else {
      setSelectedConfiguredIds((prev) => {
        const next = new Set(prev);
        visibleIds.forEach((id) => next.add(id));
        return next;
      });
    }
  };

  const handleRemoveSelectedConfigured = () => {
    if (selectedConfiguredIds.size === 0) return;
    const count = selectedConfiguredIds.size;
    setCurrentGroups((prev) => prev.filter((g) => !selectedConfiguredIds.has(g.id)));
    setSelectedConfiguredIds(new Set());
    toast({
      title: "Selected Groups Removed",
      description: `Removed ${count} group(s) from ${getTabLabel(activeGroupTab)}. Click "Save System Settings" to persist.`,
    });
  };

  const requestDeselectAllGroups = () => {
    const current = getCurrentGroups();
    if (current.length === 0) return;
    setConfirmDialog({
      open: true,
      title: `Deselect All Groups (${current.length})?`,
      description: `Are you sure you want to remove all ${current.length} group(s) from ${getTabLabel(activeGroupTab)}? This will not be saved permanently until you click "Save System Settings".`,
      actionLabel: "Deselect All",
      onConfirm: () => {
        handleDeselectAllGroups();
      },
    });
  };

  const requestRemoveSelectedConfigured = () => {
    if (selectedConfiguredIds.size === 0) return;
    const count = selectedConfiguredIds.size;
    setConfirmDialog({
      open: true,
      title: `Remove ${count} Selected Group(s)?`,
      description: `Are you sure you want to remove the ${count} selected group(s) from ${getTabLabel(activeGroupTab)}? Click "Save System Settings" after removing to persist changes.`,
      actionLabel: "Remove Selected",
      onConfirm: () => {
        handleRemoveSelectedConfigured();
      },
    });
  };

  const handleSave = async () => {
    if (!user) return;
    try {
      setSaving(true);
      const cleanFilter = (list: DriverGroup[]) => list.filter((g) => g.name.trim() || g.chat_id.trim());

      const cleanHire = cleanFilter(hireGroups);
      const cleanRent = cleanFilter(rentCarGroups);
      const cleanDriverHire = cleanFilter(driverHireGroups);
      const delay = Math.max(1, Number(broadcastDelay) || 3);

      const defaultAdmin = hireAdminPhone.trim() || rentAdminPhone.trim() || driverHireAdminPhone.trim() || adminPhone.trim();

      const { error } = await supabase
        .schema("central_cab")
        .from("settings")
        .upsert(
          {
            user_id: user.id,
            key: "cab_system_settings",
            value: {
              admin_whatsapp_number: defaultAdmin,
              hire_admin_number: hireAdminPhone.trim(),
              rent_admin_number: rentAdminPhone.trim(),
              driver_hire_admin_number: driverHireAdminPhone.trim(),
              broadcast_delay_seconds: delay,
              hire_driver_groups: cleanHire,
              rent_a_car_groups: cleanRent,
              driver_hire_groups: cleanDriverHire,
              target_driver_groups: cleanHire, // Legacy fallback
            },
            updated_at: new Date().toISOString(),
          },
          { onConflict: "user_id,key" }
        );

      if (error) throw error;

      toast({
        title: "Settings Saved Successfully",
        description: "Admin numbers, Driver groups, and anti-ban delay have been updated.",
      });
    } catch (err: any) {
      toast({
        title: "Error Saving Settings",
        description: err.message || "Failed to save system settings.",
        variant: "destructive",
      });
    } finally {
      setSaving(false);
    }
  };

  const currentGroups = getCurrentGroups();

  if (loading) {
    return (
      <div className="flex items-center justify-center p-12">
        <Loader2 className="h-7 w-7 animate-spin text-muted-foreground" />
      </div>
    );
  }

  return (
    <div className="space-y-6 max-w-7xl mx-auto">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 border-b pb-4">
        <div>
          <h2 className="text-xl font-semibold tracking-tight text-foreground">Driver Groups & Service Admins</h2>
          <p className="text-xs text-muted-foreground mt-0.5">
            Configure service-specific driver groups, dedicated admin numbers, and broadcast forwarding delays.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              const url = new URL(window.location.href);
              url.searchParams.set("tab", "broadcast");
              window.location.href = url.pathname + url.search;
            }}
            className="gap-1.5 text-xs h-8 text-muted-foreground hover:text-foreground"
          >
            <Radio className="h-3.5 w-3.5 text-primary" />
            Group Broadcast Hub
          </Button>
          <Button onClick={handleSave} disabled={saving} size="sm" className="gap-1.5 text-xs h-8">
            {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
            Save Settings
          </Button>
        </div>
      </div>

      {/* Grid: 3 Service Admin Numbers & Anti-Ban Delay */}
      <div className="grid grid-cols-1 lg:grid-cols-4 gap-4">
        {/* Card 1: 3 Dedicated Service Admins */}
        <Card className="lg:col-span-3 border bg-card shadow-xs">
          <CardHeader className="pb-3 pt-4 px-4">
            <div className="flex items-center gap-2.5">
              <div className="p-1.5 rounded-md bg-muted text-muted-foreground">
                <Smartphone className="h-4 w-4" />
              </div>
              <div>
                <CardTitle className="text-sm font-semibold">Service Admin WhatsApp Numbers</CardTitle>
                <CardDescription className="text-xs">
                  New orders and confirmation requests are routed directly to these dedicated service numbers.
                </CardDescription>
              </div>
            </div>
          </CardHeader>
          <CardContent className="px-4 pb-4 pt-1">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              {/* 1. Hire Admin */}
              <div className="p-3 rounded-lg border bg-muted/20 space-y-2">
                <div className="flex items-center justify-between">
                  <Label className="text-xs font-semibold flex items-center gap-1.5 text-foreground">
                    <Car className="h-3.5 w-3.5 text-muted-foreground" />
                    Hire Admin
                  </Label>
                  <Badge variant="secondary" className="text-[10px] font-medium px-1.5 py-0">
                    Short & Long
                  </Badge>
                </div>
                <Input
                  type="text"
                  value={hireAdminPhone}
                  onChange={(e) => setHireAdminPhone(e.target.value)}
                  placeholder="94771234567"
                  className="font-mono text-xs h-8 bg-background"
                />
                <p className="text-[10px] text-muted-foreground leading-tight">
                  Tuk, Bike, Car, Van short trips and scheduled cabs.
                </p>
              </div>

              {/* 2. Rent a Car Admin */}
              <div className="p-3 rounded-lg border bg-muted/20 space-y-2">
                <div className="flex items-center justify-between">
                  <Label className="text-xs font-semibold flex items-center gap-1.5 text-foreground">
                    <Car className="h-3.5 w-3.5 text-muted-foreground" />
                    Rent a Car Admin
                  </Label>
                  <Badge variant="secondary" className="text-[10px] font-medium px-1.5 py-0">
                    Self-Drive
                  </Badge>
                </div>
                <Input
                  type="text"
                  value={rentAdminPhone}
                  onChange={(e) => setRentAdminPhone(e.target.value)}
                  placeholder="94771234567"
                  className="font-mono text-xs h-8 bg-background"
                />
                <p className="text-[10px] text-muted-foreground leading-tight">
                  Self-drive and rental car inquiries.
                </p>
              </div>

              {/* 3. Driver Hire Admin */}
              <div className="p-3 rounded-lg border bg-muted/20 space-y-2">
                <div className="flex items-center justify-between">
                  <Label className="text-xs font-semibold flex items-center gap-1.5 text-foreground">
                    <UserCheck className="h-3.5 w-3.5 text-muted-foreground" />
                    Driver Hire Admin
                  </Label>
                  <Badge variant="secondary" className="text-[10px] font-medium px-1.5 py-0">
                    Chauffeur
                  </Badge>
                </div>
                <Input
                  type="text"
                  value={driverHireAdminPhone}
                  onChange={(e) => setDriverHireAdminPhone(e.target.value)}
                  placeholder="94771234567"
                  className="font-mono text-xs h-8 bg-background"
                />
                <p className="text-[10px] text-muted-foreground leading-tight">
                  Hire driver only / chauffeur assignments.
                </p>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Card 2: Anti-Ban Forwarding Delay */}
        <Card className="border bg-card shadow-xs">
          <CardHeader className="pb-3 pt-4 px-4">
            <div className="flex items-center gap-2.5">
              <div className="p-1.5 rounded-md bg-muted text-muted-foreground">
                <Clock className="h-4 w-4" />
              </div>
              <div>
                <CardTitle className="text-sm font-semibold">Anti-Ban Delay</CardTitle>
                <CardDescription className="text-xs">
                  Interval between group broadcasts.
                </CardDescription>
              </div>
            </div>
          </CardHeader>
          <CardContent className="px-4 pb-4 pt-1 space-y-2">
            <div className="flex items-center gap-2">
              <Input
                type="number"
                min="1"
                max="30"
                step="1"
                value={broadcastDelay}
                onChange={(e) => setBroadcastDelay(Math.max(1, parseInt(e.target.value, 10) || 1))}
                className="w-20 font-mono text-xs h-8"
              />
              <span className="text-xs text-muted-foreground">seconds + jitter</span>
            </div>
            <p className="text-[10px] text-muted-foreground leading-normal">
              Recommended: <strong>3-5s</strong> to prevent automated spam detection on WhatsApp.
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Target Driver WhatsApp Groups by Service */}
      <Card className="border bg-card shadow-xs">
        <CardHeader className="pb-3 pt-4 px-4 border-b">
          <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
            <div className="flex items-center gap-2.5">
              <div className="p-1.5 rounded-md bg-muted text-muted-foreground">
                <Users className="h-4 w-4" />
              </div>
              <div>
                <CardTitle className="text-sm font-semibold">Service-Specific WhatsApp Groups</CardTitle>
                <CardDescription className="text-xs">
                  Orders are isolated: each service broadcasts only to its assigned WhatsApp driver groups.
                </CardDescription>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                onClick={() => fetchWhatsAppGroups(true)}
                variant="outline"
                size="sm"
                disabled={fetchingGroups}
                className="gap-1.5 text-xs h-8 text-foreground"
              >
                <RefreshCw className={`h-3 w-3 ${fetchingGroups ? "animate-spin" : ""}`} />
                {fetchingGroups ? "Scanning..." : "Scan Phone Groups"}
              </Button>
              <Button onClick={handleAddGroup} variant="outline" size="sm" className="gap-1.5 text-xs h-8">
                <Plus className="h-3 w-3" />
                Add Custom Group
              </Button>
            </div>
          </div>

          {/* Minimal Clean Tabs */}
          <div className="pt-3">
            <Tabs
              value={activeGroupTab}
              onValueChange={(val) => setActiveGroupTab(val as ServiceGroupType)}
              className="w-full"
            >
              <TabsList className="grid grid-cols-3 h-9 p-1 bg-muted/60 rounded-lg max-w-2xl">
                {/* 1. Hire Drivers Tab (Covers Short & Long Distance) */}
                <TabsTrigger
                  value="hire"
                  className="text-xs font-medium px-2 py-1 data-[state=active]:bg-background data-[state=active]:text-foreground data-[state=active]:shadow-xs flex items-center justify-center gap-1.5"
                >
                  <Car className="h-3.5 w-3.5 text-primary" />
                  <span className="truncate">Hire Drivers (Short & Long)</span>
                  <Badge variant="secondary" className="text-[10px] h-4 px-1 rounded-sm ml-0.5">
                    {hireGroups.length}
                  </Badge>
                </TabsTrigger>

                {/* 2. Rent a Car Tab */}
                <TabsTrigger
                  value="rent_a_car"
                  className="text-xs font-medium px-2 py-1 data-[state=active]:bg-background data-[state=active]:text-foreground data-[state=active]:shadow-xs flex items-center justify-center gap-1.5"
                >
                  <Car className="h-3.5 w-3.5 text-indigo-500" />
                  <span className="truncate">Rent a Car</span>
                  <Badge variant="secondary" className="text-[10px] h-4 px-1 rounded-sm ml-0.5">
                    {rentCarGroups.length}
                  </Badge>
                </TabsTrigger>

                {/* 3. Driver Hire Tab */}
                <TabsTrigger
                  value="driver_hire"
                  className="text-xs font-medium px-2 py-1 data-[state=active]:bg-background data-[state=active]:text-foreground data-[state=active]:shadow-xs flex items-center justify-center gap-1.5"
                >
                  <UserCheck className="h-3.5 w-3.5 text-emerald-500" />
                  <span className="truncate">Driver Hire</span>
                  <Badge variant="secondary" className="text-[10px] h-4 px-1 rounded-sm ml-0.5">
                    {driverHireGroups.length}
                  </Badge>
                </TabsTrigger>
              </TabsList>
            </Tabs>
          </div>
        </CardHeader>

        <CardContent className="p-4 space-y-4">
          {/* Tab Description Guide */}
          <div className="p-2.5 rounded-md border bg-muted/30 text-xs flex items-center justify-between text-muted-foreground">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="h-3.5 w-3.5 text-primary shrink-0" />
              <span>
                {activeGroupTab === "hire" && (
                  <>
                    <strong>Hire Drivers (Short & Long Distance):</strong> ⚡ Short Distance Trips (HIRS) and 🚗 Long Distance Trips (HIR) both broadcast strictly to this group.
                  </>
                )}
                {activeGroupTab === "rent_a_car" && (
                  <>
                    <strong>Rent a Car Groups:</strong> 🔑 Self-drive vehicle rental inquiries (RNT) broadcast strictly to these groups.
                  </>
                )}
                {activeGroupTab === "driver_hire" && (
                  <>
                    <strong>Driver Hire Groups:</strong> 👨‍✈️ Driver/Rider only requests (DRV) broadcast strictly to these groups.
                  </>
                )}
              </span>
            </div>
            <span className="text-[11px] font-mono text-foreground font-semibold">
              {currentGroups.length} group(s) assigned
            </span>
          </div>

          {/* Discovered WhatsApp Groups Box */}
          {whatsappGroups.length > 0 && (
            <div className="p-3.5 rounded-lg border bg-muted/20 space-y-2.5">
              <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-2">
                <div className="flex items-center gap-2">
                  <Sparkles className="h-3.5 w-3.5 text-primary" />
                  <h4 className="text-xs font-semibold text-foreground">
                    Discovered Groups from Connected Phone ({whatsappGroups.length})
                  </h4>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <Button
                    type="button"
                    onClick={handleAddAllDiscoveredGroups}
                    size="sm"
                    variant="secondary"
                    className="text-xs h-7 gap-1 font-medium"
                  >
                    <Plus className="h-3 w-3" />
                    Add All to {getTabLabel(activeGroupTab)}
                  </Button>

                  <Button
                    type="button"
                    onClick={requestDeselectAllGroups}
                    variant="ghost"
                    size="sm"
                    disabled={currentGroups.length === 0}
                    className="text-xs h-7 gap-1 text-muted-foreground hover:text-destructive"
                  >
                    <X className="h-3 w-3" />
                    Deselect All ({currentGroups.length})
                  </Button>
                </div>
              </div>

              {/* Search Bar for Discovered Groups */}
              <div className="relative">
                <Search className="h-3.5 w-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
                <Input
                  type="text"
                  value={groupSearchQuery}
                  onChange={(e) => setGroupSearchQuery(e.target.value)}
                  placeholder="Search detected WhatsApp groups by name or chat ID..."
                  className="h-8 pl-8 pr-8 text-xs bg-background"
                />
                {groupSearchQuery && (
                  <button
                    type="button"
                    onClick={() => setGroupSearchQuery("")}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground text-xs"
                    title="Clear search"
                  >
                    <X className="h-3 w-3" />
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2 max-h-52 overflow-y-auto pr-1">
                {whatsappGroups
                  .filter((wg) => {
                    if (!groupSearchQuery.trim()) return true;
                    const q = groupSearchQuery.toLowerCase();
                    return (
                      (wg.name && wg.name.toLowerCase().includes(q)) ||
                      (wg.id && wg.id.toLowerCase().includes(q))
                    );
                  })
                  .map((wg) => {
                    const isAddedToCurrent = currentGroups.some((dg) => dg.chat_id === wg.id);
                    const isAddedToHire = hireGroups.some((dg) => dg.chat_id === wg.id);
                    const isAddedToRent = rentCarGroups.some((dg) => dg.chat_id === wg.id);
                    const isAddedToDriverHire = driverHireGroups.some((dg) => dg.chat_id === wg.id);

                    return (
                      <div
                        key={wg.id}
                        className={`flex items-center justify-between p-2 rounded-md border text-xs transition-colors gap-2 ${
                          isAddedToCurrent
                            ? "bg-background border-primary/40 shadow-2xs"
                            : "bg-background/80 hover:border-border"
                        }`}
                      >
                        <div className="min-w-0 flex-1">
                          <p className="font-medium text-foreground truncate text-xs">
                            {String(wg.name || "WhatsApp Group")}
                          </p>
                          <p className="font-mono text-[10px] text-muted-foreground truncate">
                            {String(wg.id || "")}
                          </p>
                          <div className="flex flex-wrap gap-1 mt-0.5">
                            {isAddedToHire && (
                              <Badge variant="outline" className="text-[9px] px-1 py-0 h-4">
                                Hire
                              </Badge>
                            )}
                            {isAddedToRent && (
                              <Badge variant="outline" className="text-[9px] px-1 py-0 h-4">
                                Rent
                              </Badge>
                            )}
                            {isAddedToDriverHire && (
                              <Badge variant="outline" className="text-[9px] px-1 py-0 h-4">
                                Driver
                              </Badge>
                            )}
                          </div>
                        </div>
                        {isAddedToCurrent ? (
                          <div className="flex items-center gap-1 shrink-0">
                            <span className="text-[10px] font-medium text-primary px-1.5 py-0.5 bg-primary/10 rounded flex items-center gap-0.5">
                              <Check className="h-3 w-3" />
                            </span>
                            <Button
                              type="button"
                              onClick={() => handleRemoveDiscoveredGroup(wg)}
                              size="sm"
                              variant="ghost"
                              className="text-xs h-6 px-1.5 text-muted-foreground hover:text-destructive"
                              title="Unselect from this service"
                            >
                              <X className="h-3 w-3" />
                            </Button>
                          </div>
                        ) : (
                          <Button
                            type="button"
                            onClick={() => handleAddDiscoveredGroup(wg)}
                            size="sm"
                            variant="outline"
                            className="text-xs h-6 px-2 gap-1 shrink-0"
                          >
                            <Plus className="h-3 w-3" /> Add
                          </Button>
                        )}
                      </div>
                    );
                  })}
              </div>
            </div>
          )}

          {/* Configured Service Driver Groups List */}
          <div className="space-y-3">
            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold text-foreground">
                  Configured Groups ({currentGroups.length})
                </span>
                {currentGroups.length > 0 && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => handleSelectAllConfigured(currentGroups)}
                    className="text-xs h-6 px-2 text-muted-foreground hover:text-foreground"
                  >
                    {currentGroups.length > 0 &&
                    currentGroups.every((g) => selectedConfiguredIds.has(g.id))
                      ? "Deselect All Checkboxes"
                      : "Select All Checkboxes"}
                  </Button>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {selectedConfiguredIds.size > 0 && (
                  <Button
                    type="button"
                    onClick={requestRemoveSelectedConfigured}
                    variant="destructive"
                    size="sm"
                    className="gap-1 text-xs h-7"
                  >
                    <Trash2 className="h-3 w-3" />
                    Remove Selected ({selectedConfiguredIds.size})
                  </Button>
                )}

                {currentGroups.length > 0 && (
                  <Button
                    type="button"
                    onClick={requestDeselectAllGroups}
                    variant="ghost"
                    size="sm"
                    className="text-xs h-7 text-muted-foreground hover:text-destructive"
                  >
                    <X className="h-3 w-3" />
                    Clear All
                  </Button>
                )}

                <Button onClick={handleAddGroup} variant="outline" size="sm" className="gap-1 text-xs h-7">
                  <Plus className="h-3 w-3" />
                  Add Custom Group
                </Button>
              </div>
            </div>

            {currentGroups.length === 0 ? (
              <div className="text-center py-8 border border-dashed rounded-lg bg-muted/10 space-y-2">
                <Users className="h-6 w-6 mx-auto text-muted-foreground/60" />
                <p className="text-xs font-medium text-foreground">
                  No groups configured for {getTabLabel(activeGroupTab)}
                </p>
                <p className="text-[11px] text-muted-foreground max-w-sm mx-auto">
                  Scan WhatsApp groups to add detected groups, or add custom group credentials manually.
                </p>
                <div className="pt-2 flex justify-center gap-2">
                  <Button onClick={() => fetchWhatsAppGroups(true)} variant="outline" size="sm" className="text-xs h-7 gap-1">
                    <RefreshCw className={`h-3 w-3 ${fetchingGroups ? "animate-spin" : ""}`} />
                    Scan Phone Groups
                  </Button>
                  <Button onClick={handleAddGroup} variant="secondary" size="sm" className="text-xs h-7 gap-1">
                    <Plus className="h-3 w-3" />
                    Add Custom Group
                  </Button>
                </div>
              </div>
            ) : (
              <div className="space-y-2">
                {currentGroups.map((group, idx) => (
                  <div
                    key={group.id}
                    className="p-3 rounded-lg border bg-card/60 space-y-2 text-xs transition-colors hover:border-border"
                  >
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <input
                          type="checkbox"
                          checked={selectedConfiguredIds.has(group.id)}
                          onChange={() => handleToggleConfiguredGroupSelection(group.id)}
                          className="h-3.5 w-3.5 rounded border-slate-300 dark:border-slate-700 text-primary focus:ring-primary cursor-pointer"
                        />
                        <span className="text-[11px] font-semibold text-muted-foreground">
                          #{idx + 1}
                        </span>
                        <span className="font-medium text-foreground">
                          {group.name || "Untitled Group"}
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <Badge variant="outline" className="text-[10px] h-4 px-1.5 font-normal">
                          {activeGroupTab === "hire"
                            ? "Hire Driver"
                            : activeGroupTab === "rent_a_car"
                            ? "Rent a Car"
                            : "Driver Hire"}
                        </Badge>
                        <Button
                          type="button"
                          onClick={() => handleRemoveGroup(group.id)}
                          variant="ghost"
                          size="sm"
                          className="h-6 w-6 p-0 text-muted-foreground hover:text-destructive"
                          title="Remove Group"
                        >
                          <Trash2 className="h-3 w-3" />
                        </Button>
                      </div>
                    </div>

                    {/* WhatsApp Groups dropdown if fetched from connected phone */}
                    {whatsappGroups.length > 0 && (
                      <div className="flex items-center gap-2 pt-1 pb-1">
                        <Label className="text-[10px] text-muted-foreground shrink-0">
                          Auto-Fill from WhatsApp:
                        </Label>
                        <select
                          aria-label="Select WhatsApp Group"
                          value={group.chat_id || ""}
                          onChange={(e) => {
                            const selectedChatId = e.target.value;
                            if (!selectedChatId) {
                              handleGroupChange(group.id, "chat_id", "");
                              return;
                            }
                            const found = whatsappGroups.find((g) => g.id === selectedChatId);
                            if (found) {
                              handleGroupChange(group.id, "name", found.name);
                              handleGroupChange(group.id, "chat_id", found.id);
                              toast({
                                title: "Group Linked",
                                description: `Linked to "${found.name}"`,
                              });
                            } else {
                              handleGroupChange(group.id, "chat_id", selectedChatId);
                            }
                          }}
                          className="h-7 w-full rounded border border-input bg-background px-2 text-xs text-foreground"
                        >
                          <option value="">-- Select from detected phone groups --</option>
                          {whatsappGroups
                            .filter((wg) => wg && wg.id)
                            .map((wg) => (
                              <option key={String(wg.id)} value={String(wg.id)}>
                                {String(wg.name || "Unnamed Group")} ({String(wg.id)})
                              </option>
                            ))}
                        </select>
                      </div>
                    )}

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                      <div>
                        <Label className="text-[10px] text-muted-foreground block mb-0.5">
                          Display Name
                        </Label>
                        <Input
                          type="text"
                          value={group.name}
                          onChange={(e) => handleGroupChange(group.id, "name", e.target.value)}
                          placeholder="e.g. Kandy Drivers"
                          className="text-xs h-7 bg-background"
                        />
                      </div>
                      <div>
                        <Label className="text-[10px] text-muted-foreground block mb-0.5">
                          WhatsApp Chat ID (@g.us)
                        </Label>
                        <Input
                          type="text"
                          value={group.chat_id}
                          onChange={(e) => handleGroupChange(group.id, "chat_id", e.target.value)}
                          placeholder="120363012345678901@g.us"
                          className="text-xs h-7 font-mono bg-background"
                        />
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Group Isolation Notice */}
          <div className="rounded-md bg-muted/40 border p-2.5 text-xs text-muted-foreground flex items-center gap-2">
            <Radio className="h-3.5 w-3.5 text-primary shrink-0" />
            <span>
              <strong>Strict Group Isolation:</strong> Taxi & cab orders (short trips & scheduled) go only to Hire Driver groups. Rent a car inquiries go only to Rent a Car groups. Driver hire requests go only to Driver Hire groups.
            </span>
          </div>
        </CardContent>
      </Card>

      {/* Confirmation Modal */}
      <AlertDialog open={confirmDialog.open} onOpenChange={(open) => setConfirmDialog((prev) => ({ ...prev, open }))}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="text-base">{confirmDialog.title}</AlertDialogTitle>
            <AlertDialogDescription className="text-xs">{confirmDialog.description}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="text-xs h-8">Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90 text-xs h-8"
              onClick={() => {
                confirmDialog.onConfirm();
              }}
            >
              {confirmDialog.actionLabel}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
