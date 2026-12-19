import React, { useState, useEffect } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { useToast } from "@/hooks/use-toast";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Car,
  Bike,
  Navigation,
  Phone,
  Clock,
  CheckCircle2,
  XCircle,
  RefreshCw,
  Loader2,
  MapPin,
  ArrowRight,
  ChevronDown,
  ChevronUp,
  Send,
  Eye,
  AlertTriangle,
  UserCheck,
  Plus,
  Radio,
  Search,
  X,
} from "lucide-react";
import OrderDetailDispatchCard from "./OrderDetailDispatchCard";
import { DriverGroup } from "./CabSystemSettings";
import DriverAssignConfirmModal from "./DriverAssignConfirmModal";
import CreateManualOrderModal from "./CreateManualOrderModal";
import OrderBroadcastStatusModal from "./OrderBroadcastStatusModal";

export interface CabOrder {
  id: string;
  order_code: string;
  service_type: string;
  customer_name: string;
  customer_phone: string;
  vehicle_type: string;
  pickup_address: string;
  dropoff_address: string;
  trip_type?: "one_way" | "round_trip";
  delivery_items?: string;
  booking_type?: "now" | "schedule";
  scheduled_time?: string;
  distance_km: number;
  total_fare: number;
  status: "pending" | "assigned" | "confirmed" | "completed" | "cancelled";
  assigned_voice_url?: string;
  broadcasted_groups?: any[];
  special_instructions?: string;
  created_at: string;
  custom_fields?: any;
}

export default function CabOrdersList() {
  const [orders, setOrders] = useState<CabOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [cancellingOrderId, setCancellingOrderId] = useState<string | null>(null);
  const [driverGroups, setDriverGroups] = useState<DriverGroup[]>([]);
  const [hireGroups, setHireGroups] = useState<DriverGroup[]>([]);
  const [rentCarGroups, setRentCarGroups] = useState<DriverGroup[]>([]);
  const [driverHireGroups, setDriverHireGroups] = useState<DriverGroup[]>([]);
  const [activeServiceTab, setActiveServiceTab] = useState<"all" | "taxi" | "rent" | "driver_hire">("all");
  const [expandedOrderId, setExpandedOrderId] = useState<string | null>(null);
  const [broadcastStatusOrderCode, setBroadcastStatusOrderCode] = useState<string | null>(null);
  const [confirmModalOrder, setConfirmModalOrder] = useState<CabOrder | null>(null);
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [activeStageTab, setActiveStageTab] = useState<"all" | "pending" | "dispatched" | "confirmation" | "confirmed" | "cancelled">("all");
  const [searchQuery, setSearchQuery] = useState("");

  const { user } = useAuth();
  const { toast } = useToast();

  useEffect(() => {
    if (user) {
      fetchOrders();
      fetchSettings();
    }
  }, [user]);

  const fetchSettings = async () => {
    try {
      const { data } = await supabase
        .schema("central_cab")
        .from("settings")
        .select("value")
        .eq("key", "cab_system_settings")
        .maybeSingle();

      if (data?.value) {
        const val = data.value;
        const parsedHire = Array.isArray(val.hire_driver_groups) ? val.hire_driver_groups : [];
        const parsedRent = Array.isArray(val.rent_a_car_groups) ? val.rent_a_car_groups : [];
        const parsedDriver = Array.isArray(val.driver_hire_groups) ? val.driver_hire_groups : [];
        const fallback = Array.isArray(val.target_driver_groups) ? val.target_driver_groups : [];

        setHireGroups(parsedHire.length > 0 ? parsedHire : fallback);
        setRentCarGroups(parsedRent);
        setDriverHireGroups(parsedDriver);
        setDriverGroups(parsedHire.length > 0 ? [...parsedHire, ...parsedRent, ...parsedDriver] : fallback);
      }
    } catch (err) {
      console.warn("Load settings error:", err);
    }
  };

  // Strictly isolate driver groups by service so orders do NOT collide
  const getGroupsForOrder = (order: CabOrder): { groups: DriverGroup[]; serviceCategory: string } => {
    const sType = String(order.service_type || "").toLowerCase();
    const code = String(order.order_code || "").toUpperCase();

    if (sType.includes("rent") || code.startsWith("RNT")) {
      return { groups: rentCarGroups, serviceCategory: "Rent a Car" };
    }
    if (sType.includes("driver") || code.startsWith("DRV") || code.startsWith("DH")) {
      return { groups: driverHireGroups, serviceCategory: "Driver Hire" };
    }
    // Default: Hire Drivers (covers both Short Trips "ride_now", "HIRS", Bike, Tuk and Long Distance "ride_schedule", "HIR", Outstation, Car, Van)
    return { groups: hireGroups, serviceCategory: "Hire Drivers (Short & Long)" };
  };

  const fetchOrders = async () => {
    try {
      setLoading(true);
      const { data, error } = await supabase
        .schema("central_cab")
        .from("orders")
        .select("*")
        .eq("user_id", user?.id)
        .order("created_at", { ascending: false });

      if (error) {
        console.error("Fetch cab orders error:", error);
      } else {
        const orderList = data || [];
        setOrders(orderList);
      }
    } catch (err) {
      console.error("Load orders error:", err);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  const updateOrderStatus = async (orderId: string, newStatus: CabOrder["status"]) => {
    try {
      const { error } = await supabase
        .schema("central_cab")
        .from("orders")
        .update({ status: newStatus, updated_at: new Date().toISOString() })
        .eq("id", orderId);

      if (error) throw error;

      setOrders((prev) =>
        prev.map((o) => (o.id === orderId ? { ...o, status: newStatus } : o))
      );

      toast({
        title: "Order Status Updated",
        description: `Order marked as ${newStatus}.`,
      });
    } catch (err: any) {
      toast({
        title: "Update Failed",
        description: err.message,
        variant: "destructive",
      });
    }
  };

  const handleBroadcastCancellation = async (order: CabOrder, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    try {
      setCancellingOrderId(order.id);
      const groups = order.broadcasted_groups || [];
      if (groups.length === 0) {
        toast({
          title: "No Driver Groups",
          description: "This order was not previously broadcasted to any driver groups.",
          variant: "destructive",
        });
        return;
      }

      const cancelText = `🚫 *ඇණවුම අවලංගු කරන ලදී (Order Cancelled)*\n━━━━━━━━━━━━━━━━━━━━\n🆔 *Order Code:* #${order.order_code}\n📁 *සේවාව:* ${order.service_type || "Transport"}\n━━━━━━━━━━━━━━━━━━━━\nමෙම වෙන්කිරීම පාරිභෝගිකයා විසින් අවලංගු කර ඇති බැවින් තවදුරටත් වලංගු නොවේ.`;

      const queueRows = groups.map((g: any) => {
        const chatId = g.chat_id || g.group_chat_id || (driverGroups.find((dg) => dg.name === g.group_name)?.chat_id) || g.group_name;
        return {
          order_code: order.order_code,
          user_id: user?.id || order.id,
          group_chat_id: chatId,
          group_name: g.group_name || "Driver Group",
          message_text: cancelText,
          status: "pending",
        };
      });

      const { error: insErr } = await supabase
        .schema("central_cab")
        .from("order_broadcast_queue")
        .insert(queueRows);

      if (insErr) throw insErr;

      supabase.functions
        .invoke("send-broadcast-central_cab", {
          body: { trigger: "admin_manual_cancel_send", orderCode: order.order_code },
        })
        .catch((err) => console.warn("Trigger send-broadcast cancel error:", err));

      // Also send private WhatsApp alert to assigned driver if one was assigned
      const assignedDriverPhone = order.custom_fields?.assigned_driver_phone;
      if (assignedDriverPhone) {
        supabase.functions
          .invoke("send-whatsapp-central_cab", {
            body: {
              to: assignedDriverPhone,
              message: `🚫 *CENTRAL CAB - HIRE CANCELLED / අවලංගු කරන ලදී*\n━━━━━━━━━━━━━━━━━━━━\n🆔 *Order Code:* #${order.order_code}\n👤 *Customer:* ${order.customer_name}\n━━━━━━━━━━━━━━━━━━━━\n⚠️ This assigned hire has been cancelled by the customer/admin. Please do NOT proceed to pickup.`,
            },
          })
          .catch((err) => console.warn("Driver cancellation dispatch error:", err));
      }

      const updatedCustom = {
        ...(order.custom_fields || {}),
        cancel_broadcasted: true,
        cancel_broadcasted_at: new Date().toISOString(),
      };

      await supabase
        .schema("central_cab")
        .from("orders")
        .update({
          custom_fields: updatedCustom,
          updated_at: new Date().toISOString(),
        })
        .eq("id", order.id);

      toast({
        title: "🚫 Cancellation Alert Broadcasted!",
        description: `Order #${order.order_code} cancellation alert dispatched to ${groups.length} driver group(s).`,
      });

      fetchOrders();
    } catch (err: any) {
      toast({
        title: "Cancel Broadcast Failed",
        description: err.message || "Failed to broadcast cancellation.",
        variant: "destructive",
      });
    } finally {
      setCancellingOrderId(null);
    }
  };

  const getStatusBadge = (order: CabOrder) => {
    const isCancelled = order.status === "cancelled";
    const isBroadcasted = Array.isArray(order.broadcasted_groups) && order.broadcasted_groups.length > 0;

    if (isCancelled) {
      if (isBroadcasted) {
        return (
          <Badge variant="destructive" className="bg-red-600 hover:bg-red-700 font-bold gap-1 text-[11px]">
            <XCircle className="h-3 w-3" />
            Cancelled (Dispatched)
          </Badge>
        );
      }
      return (
        <Badge variant="destructive" className="bg-rose-100 text-rose-800 border-rose-300 font-bold text-[11px]">
          Cancelled
        </Badge>
      );
    }

    switch (order.status) {
      case "confirmed":
        return <Badge className="bg-emerald-500 hover:bg-emerald-600">Confirmed</Badge>;
      case "assigned":
        return <Badge className="bg-blue-600 hover:bg-blue-700">Dispatched</Badge>;
      case "completed":
        return <Badge variant="outline" className="text-muted-foreground border-muted-foreground">Completed</Badge>;
      case "pending":
      default:
        return <Badge variant="secondary" className="bg-amber-100 text-amber-900 border-amber-300 font-bold">Pending Review</Badge>;
    }
  };

  const formatLKR = (amount: number) => {
    return `LKR ${Number(amount || 0).toLocaleString("en-US", { minimumFractionDigits: 2 })}`;
  };

  // Filter orders by service tab and stage sub-tab
  const filteredOrders = orders.filter((order) => {
    let serviceMatch = true;
    if (activeServiceTab === "driver_hire") {
      serviceMatch = order.service_type === "driver_hire" || Boolean(order.service_type?.includes("driver"));
    } else if (activeServiceTab === "rent") {
      serviceMatch = order.service_type === "rent_a_car" || Boolean(order.service_type?.includes("rent"));
    } else if (activeServiceTab === "taxi") {
      serviceMatch = !order.service_type?.includes("rent") && !order.service_type?.includes("driver");
    }

    if (!serviceMatch) return false;

    const q = searchQuery.trim().toLowerCase().replace(/^#/, "");
    if (q) {
      const cf = order.custom_fields || {};
      const haystack = [
        order.order_code,
        order.customer_name,
        order.customer_phone,
        (order as any).whatsapp_phone,
        order.pickup_address,
        order.dropoff_address,
        order.vehicle_type,
        cf.assigned_driver_name,
        cf.assigned_driver_phone,
        cf.assigned_vehicle_number,
        cf.pickup_district,
        cf.dropoff_district,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      if (!haystack.includes(q)) return false;
    }

    if (activeStageTab === "all") return true;
    if (activeStageTab === "pending") return order.status === "pending";
    if (activeStageTab === "dispatched") return order.status === "assigned";
    if (activeStageTab === "confirmation") {
      // Sub-tab for orders waiting for driver/owner assignment
      return order.status !== "cancelled" && (!order.custom_fields?.assigned_driver_phone || order.status !== "confirmed");
    }
    if (activeStageTab === "confirmed") return order.status === "confirmed";
    if (activeStageTab === "cancelled") return order.status === "cancelled";

    return true;
  });

  return (
    <Card className="border shadow-sm">
      <CardHeader className="pb-4">
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
          <div>
            <CardTitle className="text-lg font-bold flex items-center gap-2">
              <Car className="h-5 w-5 text-primary" />
              Central Cab Bookings & Dispatch Center
            </CardTitle>
            <CardDescription className="text-xs">
              Live customer ride and rental requests. Review routes and send to driver groups with one click.
            </CardDescription>
          </div>
          <div className="flex items-center gap-2 w-full sm:w-auto">
            <Button
              type="button"
              onClick={() => setIsCreateModalOpen(true)}
              size="sm"
              className="flex-1 sm:flex-none h-10 sm:h-8 gap-1.5 text-xs bg-primary text-primary-foreground font-bold shadow-xs hover:bg-primary/90 touch-manipulation"
            >
              <Plus className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
              Create Manual Booking
            </Button>
            <Button
              type="button"
              onClick={() => {
                setRefreshing(true);
                fetchOrders();
              }}
              variant="outline"
              size="sm"
              disabled={refreshing || loading}
              className="h-10 sm:h-8 gap-1.5 text-xs shrink-0 touch-manipulation"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`} />
              Refresh
            </Button>
          </div>
        </div>

          {/* Service Filter Tabs + Universal Search Bar */}
          <div className="pt-2 flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
            <Tabs
              value={activeServiceTab}
              onValueChange={(val) => setActiveServiceTab(val as any)}
              className="w-full lg:w-auto"
            >
              <TabsList className="grid grid-cols-2 sm:grid-cols-4 max-w-xl h-auto gap-1 p-1">
                <TabsTrigger value="all" className="text-xs font-bold gap-1.5 py-2 sm:py-1.5">
                  <span>📋 All Orders</span>
                  <span className="text-[10px] opacity-75">({orders.length})</span>
                </TabsTrigger>
                <TabsTrigger value="taxi" className="text-xs font-bold gap-1.5 py-2 sm:py-1.5">
                  <span>🚖 Taxi & Cabs</span>
                  <span className="text-[10px] opacity-75">
                    ({orders.filter((o) => !o.service_type?.includes("rent") && !o.service_type?.includes("driver")).length})
                  </span>
                </TabsTrigger>
                <TabsTrigger value="rent" className="text-xs font-bold gap-1.5 py-2 sm:py-1.5">
                  <span>🚗 Rent a Car</span>
                  <span className="text-[10px] opacity-75">
                    ({orders.filter((o) => o.service_type?.includes("rent")).length})
                  </span>
                </TabsTrigger>
                <TabsTrigger value="driver_hire" className="text-xs font-bold gap-1.5 py-2 sm:py-1.5">
                  <span>👨‍✈️ Driver Hire</span>
                  <span className="text-[10px] opacity-75">
                    ({orders.filter((o) => o.service_type?.includes("driver")).length})
                  </span>
                </TabsTrigger>
              </TabsList>
            </Tabs>

            <div className="relative w-full lg:w-80 shrink-0">
              <Search className="h-3.5 w-3.5 text-muted-foreground absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <Input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search Hire ID, Driver/Customer Phone, Name..."
                className="h-9 pl-8 pr-8 text-xs bg-background"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery("")}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                  title="Clear search"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </div>

          {/* Stage Sub-Tabs (All, Pending, Dispatched, Confirmation, Confirmed, Cancelled) */}
          <div className="pt-3 flex flex-wrap items-center gap-1.5 border-t mt-2">
            <Button
              size="sm"
              variant={activeStageTab === "all" ? "default" : "outline"}
              className="h-7 text-xs font-semibold px-2.5 rounded-full"
              onClick={() => setActiveStageTab("all")}
            >
              All Bookings ({orders.length})
            </Button>
            <Button
              size="sm"
              variant={activeStageTab === "pending" ? "default" : "outline"}
              className="h-7 text-xs font-semibold px-2.5 rounded-full"
              onClick={() => setActiveStageTab("pending")}
            >
              Pending Review ({orders.filter((o) => o.status === "pending").length})
            </Button>
            <Button
              size="sm"
              variant={activeStageTab === "dispatched" ? "default" : "outline"}
              className="h-7 text-xs font-semibold px-2.5 rounded-full"
              onClick={() => setActiveStageTab("dispatched")}
            >
              Dispatched ({orders.filter((o) => o.status === "assigned").length})
            </Button>
            <Button
              size="sm"
              variant={activeStageTab === "confirmation" ? "default" : "outline"}
              className={`h-7 text-xs font-bold px-2.5 rounded-full gap-1.5 ${
                activeStageTab === "confirmation"
                  ? "bg-emerald-600 hover:bg-emerald-700 text-white shadow-xs"
                  : "border-emerald-500 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-50"
              }`}
              onClick={() => setActiveStageTab("confirmation")}
            >
              <UserCheck className="h-3.5 w-3.5" />
              Confirmation / To Assign (
              {
                orders.filter(
                  (o) =>
                    o.status !== "cancelled" &&
                    (!o.custom_fields?.assigned_driver_phone || o.status !== "confirmed")
                ).length
              }
              )
            </Button>
            <Button
              size="sm"
              variant={activeStageTab === "confirmed" ? "default" : "outline"}
              className="h-7 text-xs font-semibold px-2.5 rounded-full"
              onClick={() => setActiveStageTab("confirmed")}
            >
              Confirmed ({orders.filter((o) => o.status === "confirmed").length})
            </Button>
            <Button
              size="sm"
              variant={activeStageTab === "cancelled" ? "default" : "outline"}
              className="h-7 text-xs font-semibold px-2.5 rounded-full"
              onClick={() => setActiveStageTab("cancelled")}
            >
              Cancelled ({orders.filter((o) => o.status === "cancelled").length})
            </Button>
          </div>
      </CardHeader>

      <CardContent className="p-0">
        {loading ? (
          <div className="flex items-center justify-center p-12">
            <Loader2 className="h-8 w-8 animate-spin text-primary" />
          </div>
        ) : filteredOrders.length === 0 ? (
          <div className="text-center py-12 px-4">
            <Car className="h-10 w-10 mx-auto text-muted-foreground/40 mb-3" />
            <p className="text-base font-semibold">No Bookings Found</p>
            <p className="text-xs text-muted-foreground mt-1 max-w-sm mx-auto">
              Incoming WhatsApp customer bookings will appear here. Expand any order to inspect details and dispatch.
            </p>
          </div>
        ) : (
          <>
          {/* Mobile Card List View (< md) — 100% responsive, zero horizontal overflow */}
          <div className="block md:hidden divide-y">
            {filteredOrders.map((order) => {
              const isExpanded = expandedOrderId === order.id;
              const isBroadcasted = Array.isArray(order.broadcasted_groups) && order.broadcasted_groups.length > 0;
              const isManual = Boolean(order.custom_fields?.manual_creation || order.custom_fields?.created_by_admin);
              const target = getGroupsForOrder(order);

              return (
                <div key={order.id} className={`p-3 space-y-2.5 ${isExpanded ? "bg-primary/[0.03]" : ""}`}>
                  <div
                    className="space-y-2 cursor-pointer"
                    onClick={() => setExpandedOrderId(isExpanded ? null : order.id)}
                  >
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <div className="flex items-center gap-1.5">
                        <span className="font-mono font-bold text-sm text-primary">#{order.order_code}</span>
                        {isManual ? (
                          <Badge className="bg-purple-600 text-white font-bold text-[10px] px-1.5 py-0">Manual</Badge>
                        ) : (
                          <Badge className="bg-emerald-600 text-white font-bold text-[10px] px-1.5 py-0">WhatsApp</Badge>
                        )}
                      </div>
                      {getStatusBadge(order)}
                    </div>

                    <div className="flex items-center justify-between gap-2 text-xs">
                      <div className="min-w-0">
                        <div className="font-semibold text-sm truncate">{order.customer_name}</div>
                        <a
                          href={`https://wa.me/${order.customer_phone.replace(/\D/g, "")}`}
                          target="_blank"
                          rel="noreferrer"
                          onClick={(e) => e.stopPropagation()}
                          className="text-xs text-muted-foreground inline-flex items-center gap-1 hover:text-emerald-600"
                        >
                          <Phone className="h-3 w-3" />
                          {order.customer_phone}
                        </a>
                      </div>
                      <div className="text-right shrink-0">
                        <div className="text-sm font-bold text-foreground">{formatLKR(order.total_fare)}</div>
                        <div className="text-[11px] text-muted-foreground">{order.distance_km} KM</div>
                      </div>
                    </div>

                    <div className="text-xs space-y-0.5 bg-muted/40 rounded-lg p-2">
                      <div className="flex items-start gap-1.5 text-muted-foreground">
                        <MapPin className="h-3.5 w-3.5 text-emerald-600 shrink-0 mt-0.5" />
                        <span className="break-words">{order.pickup_address}</span>
                      </div>
                      <div className="flex items-start gap-1.5 text-muted-foreground">
                        <ArrowRight className="h-3.5 w-3.5 text-red-500 shrink-0 mt-0.5" />
                        <span className="break-words">{order.dropoff_address}</span>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                      <Badge variant="outline" className="text-[10px]">
                        {order.vehicle_type}
                        {order.trip_type === "round_trip" ? " (Round Trip)" : ""}
                      </Badge>
                      {order.booking_type === "schedule" && order.scheduled_time && (
                        <span className="inline-flex items-center gap-1 text-[10px] text-amber-700 bg-amber-50 px-1.5 py-0.5 rounded border border-amber-200 font-medium">
                          <Clock className="h-3 w-3" />
                          {order.scheduled_time}
                        </span>
                      )}
                      {isBroadcasted && (
                        <span className="inline-flex items-center gap-1 text-[10px] text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded border border-emerald-200 font-semibold">
                          <CheckCircle2 className="h-3 w-3" />
                          Sent ({order.broadcasted_groups?.length})
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 pt-1">
                    {order.status !== "cancelled" && (
                      <Button
                        type="button"
                        size="sm"
                        onClick={(e) => {
                          e.stopPropagation();
                          setConfirmModalOrder(order);
                        }}
                        className="flex-1 h-9 text-xs gap-1.5 font-bold bg-emerald-600 hover:bg-emerald-700 text-white touch-manipulation"
                      >
                        <UserCheck className="h-3.5 w-3.5" />
                        {order.status === "confirmed" ? "Edit Driver" : "Assign Driver"}
                      </Button>
                    )}
                    <Button
                      type="button"
                      variant={isExpanded ? "secondary" : "outline"}
                      size="sm"
                      onClick={() => setExpandedOrderId(isExpanded ? null : order.id)}
                      className="flex-1 h-9 text-xs gap-1.5 font-semibold touch-manipulation"
                    >
                      {isExpanded ? (
                        <>
                          Hide Details
                          <ChevronUp className="h-3.5 w-3.5" />
                        </>
                      ) : (
                        <>
                          <Send className="h-3.5 w-3.5 text-primary" />
                          Review & Send
                          <ChevronDown className="h-3.5 w-3.5" />
                        </>
                      )}
                    </Button>
                  </div>

                  {isExpanded && (
                    <div className="pt-2">
                      <OrderDetailDispatchCard
                        order={order}
                        driverGroups={target.groups}
                        serviceCategoryName={target.serviceCategory}
                        onOrderUpdated={() => fetchOrders()}
                        onClose={() => setExpandedOrderId(null)}
                      />
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* Desktop Table View (md+) */}
          <div className="hidden md:block overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow className="bg-muted/40 hover:bg-muted/40">
                  <TableHead className="w-[110px] font-bold">Order ID</TableHead>
                  <TableHead className="w-[105px] font-bold">Source</TableHead>
                  <TableHead className="w-[160px] font-bold">Customer</TableHead>
                  <TableHead className="w-[160px] font-bold">Service & Vehicle</TableHead>
                  <TableHead className="min-w-[200px] font-bold">Route (Pickup → Drop)</TableHead>
                  <TableHead className="w-[120px] font-bold">Distance & Fare</TableHead>
                  <TableHead className="w-[120px] font-bold">Status</TableHead>
                  <TableHead className="w-[155px] font-bold">Broadcast & Customer Info</TableHead>
                  <TableHead className="w-[150px] text-right font-bold">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredOrders.map((order) => {
                  const isExpanded = expandedOrderId === order.id;
                  const isBroadcasted = Array.isArray(order.broadcasted_groups) && order.broadcasted_groups.length > 0;

                  return (
                    <React.Fragment key={order.id}>
                      <TableRow
                        className={`hover:bg-muted/40 cursor-pointer transition-colors ${
                          isExpanded ? "bg-primary/[0.04] border-b-0" : ""
                        }`}
                        onClick={() => setExpandedOrderId(isExpanded ? null : order.id)}
                      >
                        <TableCell className="font-mono font-bold text-primary">
                          #{order.order_code}
                        </TableCell>

                        <TableCell>
                          {Boolean(order.custom_fields?.manual_creation || order.custom_fields?.created_by_admin) ? (
                            <Badge className="bg-purple-600 hover:bg-purple-700 text-white font-bold text-[11px] px-2 py-0.5 shadow-2xs">
                              Manual
                            </Badge>
                          ) : (
                            <Badge className="bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-[11px] px-2 py-0.5 shadow-2xs">
                              WhatsApp
                            </Badge>
                          )}
                        </TableCell>

                        <TableCell>
                          <div className="font-medium text-sm">{order.customer_name}</div>
                          <a
                            href={`https://wa.me/${order.customer_phone.replace(/\D/g, "")}`}
                            target="_blank"
                            rel="noreferrer"
                            onClick={(e) => e.stopPropagation()}
                            className="text-xs text-muted-foreground flex items-center gap-1 hover:text-emerald-600 transition-colors"
                          >
                            <Phone className="h-3 w-3" />
                            {order.customer_phone}
                          </a>
                        </TableCell>

                        <TableCell>
                          <div className="flex items-center gap-1.5 text-xs font-semibold">
                            <Car className="h-3.5 w-3.5 text-blue-600" />
                            <span className="capitalize">{order.service_type || "Transport"}</span>
                          </div>
                          <div className="text-xs text-muted-foreground">
                            {order.vehicle_type}
                            {order.trip_type === "round_trip" && " (Round Trip)"}
                          </div>
                          {order.booking_type === "schedule" && order.scheduled_time && (
                            <div className="flex items-center gap-1 text-[11px] text-amber-700 bg-amber-50 px-1.5 py-0.5 rounded border border-amber-200 mt-1 w-fit font-medium">
                              <Clock className="h-3 w-3" />
                              <span>Sched: {order.scheduled_time}</span>
                            </div>
                          )}
                          {order.booking_type === "now" && (
                            <div className="flex items-center gap-1 text-[10px] text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded border border-emerald-200 mt-1 w-fit font-medium">
                              <span>Immediate (Now)</span>
                            </div>
                          )}
                          {order.custom_fields?.assigned_driver_name && (
                            <div className="flex items-center gap-1 text-[11px] text-emerald-800 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 px-1.5 py-0.5 rounded border border-emerald-300 mt-1 w-fit font-semibold shadow-2xs">
                              <UserCheck className="h-3 w-3 text-emerald-600 shrink-0" />
                              <span className="truncate max-w-[140px]" title={`${order.custom_fields.assigned_driver_name} (${order.custom_fields.assigned_driver_phone})`}>
                                {order.custom_fields.assigned_driver_name}
                              </span>
                            </div>
                          )}
                        </TableCell>

                        <TableCell className="max-w-[240px]">
                          {Boolean(
                            order.custom_fields?.is_multi_stop ||
                              order.custom_fields?.raw_data?.is_multi_stop ||
                              (Array.isArray(order.custom_fields?.stops) && order.custom_fields.stops.length >= 2)
                          ) && (
                            <Badge
                              variant="outline"
                              className="mb-1 text-[10px] font-bold bg-indigo-50 text-indigo-700 border-indigo-300 dark:bg-indigo-950/50 dark:text-indigo-300 dark:border-indigo-700 px-1.5 py-0"
                            >
                              🗺️ Multi-Stop (
                              {(order.custom_fields?.stops?.length ||
                                order.custom_fields?.raw_data?.stops?.length ||
                                2)}{" "}
                              Stops)
                            </Badge>
                          )}
                          <div className="text-xs flex items-center gap-1 text-muted-foreground">
                            <MapPin className="h-3 w-3 text-emerald-600 shrink-0" />
                            <span className="truncate" title={order.pickup_address}>
                              {order.pickup_address}
                            </span>
                          </div>
                          <div className="text-xs flex items-center gap-1 text-muted-foreground mt-0.5">
                            <ArrowRight className="h-3 w-3 text-red-500 shrink-0" />
                            <span className="truncate" title={order.dropoff_address}>
                              {order.dropoff_address}
                            </span>
                          </div>
                        </TableCell>

                        <TableCell>
                          <div className="text-xs font-semibold">{formatLKR(order.total_fare)}</div>
                          <div className="text-[11px] text-muted-foreground">
                            {order.distance_km} KM
                          </div>
                        </TableCell>

                        <TableCell>{getStatusBadge(order)}</TableCell>

                        <TableCell onClick={(e) => e.stopPropagation()}>
                          <div className="space-y-1">
                            <button
                              type="button"
                              onClick={() => setBroadcastStatusOrderCode(order.order_code)}
                              title="Click to view live broadcast queue status (Sent / Pending / Failed)"
                              className="block text-left hover:opacity-80 transition-opacity"
                            >
                              {isBroadcasted ? (
                                <div className="flex items-center gap-1 text-[11px] text-emerald-700 font-semibold bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200 w-fit cursor-pointer">
                                  <CheckCircle2 className="h-3 w-3" />
                                  <span>Sent ({order.broadcasted_groups?.length} Grps)</span>
                                  <Radio className="h-2.5 w-2.5 ml-0.5 text-emerald-600" />
                                </div>
                              ) : (
                                <span className="inline-flex items-center gap-1 text-[11px] text-amber-700 bg-amber-50 px-2 py-0.5 rounded border border-amber-200 font-medium cursor-pointer">
                                  <span>Not Sent Yet</span>
                                  <Radio className="h-2.5 w-2.5 text-amber-600" />
                                </span>
                              )}
                            </button>
                            {(() => {
                              const custSentCount =
                                Number(order.custom_fields?.customer_sent_count) > 0
                                  ? Number(order.custom_fields.customer_sent_count)
                                  : order.custom_fields?.saved_and_sent_to_customer
                                  ? 1
                                  : 0;
                              return custSentCount > 0 ? (
                                <div className="flex items-center gap-1 text-[11px] text-blue-700 font-semibold bg-blue-50 px-2 py-0.5 rounded border border-blue-200 w-fit">
                                  <CheckCircle2 className="h-3 w-3" />
                                  <span>Customer: Sent ({custSentCount})</span>
                                </div>
                              ) : (
                                <span className="inline-block text-[11px] text-slate-600 bg-slate-100 px-2 py-0.5 rounded border border-slate-200 font-medium">
                                  Customer: Not Sent
                                </span>
                              );
                            })()}
                            {order.assigned_voice_url && (
                              <div className="flex items-center gap-1 text-[11px] text-purple-700 font-bold bg-purple-100 px-2 py-0.5 rounded border border-purple-300 w-fit animate-pulse">
                                <span>🎙️ Voice Uploaded</span>
                              </div>
                            )}
                            {order.custom_fields?.assigned_driver_license_url && (
                              <div className="flex items-center gap-1 text-[11px] text-indigo-700 font-semibold bg-indigo-50 px-2 py-0.5 rounded border border-indigo-200 w-fit">
                                <span>🪪 License Attached</span>
                              </div>
                            )}
                          </div>
                        </TableCell>

                        <TableCell className="text-right space-x-1.5" onClick={(e) => e.stopPropagation()}>
                          {/* Cancel Alert Broadcast Button (Only if cancelled AND was already broadcasted to drivers) */}
                          {order.status === "cancelled" && isBroadcasted && !order.custom_fields?.cancel_broadcasted && (
                            <Button
                              onClick={(e) => handleBroadcastCancellation(order, e)}
                              disabled={cancellingOrderId === order.id}
                              size="sm"
                              variant="destructive"
                              className="h-8 text-xs gap-1.5 font-bold shadow-sm bg-red-600 hover:bg-red-700"
                              title="Broadcast cancellation message to dispatched driver groups"
                            >
                              {cancellingOrderId === order.id ? (
                                <>
                                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                  Sending...
                                </>
                              ) : (
                                <>
                                  <AlertTriangle className="h-3.5 w-3.5" />
                                  Send Cancel Alert
                                </>
                              )}
                            </Button>
                          )}

                          {order.status === "cancelled" && isBroadcasted && order.custom_fields?.cancel_broadcasted && (
                            <Badge variant="outline" className="text-[11px] text-red-600 border-red-300 bg-red-50 font-bold mr-1 py-1">
                              Cancel Sent ✓
                            </Badge>
                          )}

                          {order.status !== "cancelled" && (
                            <Button
                              onClick={(e) => {
                                e.stopPropagation();
                                setConfirmModalOrder(order);
                              }}
                              size="sm"
                              variant={order.status === "confirmed" ? "outline" : "default"}
                              className={`h-8 text-xs gap-1 font-bold shadow-xs ${
                                order.status === "confirmed"
                                  ? "text-emerald-700 border-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950"
                                  : "bg-emerald-600 hover:bg-emerald-700 text-white"
                              }`}
                              title="Assign driver or vehicle owner and dispatch 3-way confirmation"
                            >
                              <UserCheck className="h-3.5 w-3.5" />
                              {order.status === "confirmed" ? "Edit Driver" : "Assign Driver"}
                            </Button>
                          )}

                          <Button
                            onClick={() => setExpandedOrderId(isExpanded ? null : order.id)}
                            size="sm"
                            variant={isExpanded ? "default" : order.status === "cancelled" ? "outline" : "outline"}
                            className="h-8 text-xs gap-1.5 font-semibold shadow-sm"
                          >
                            {isExpanded ? (
                              <>
                                <ChevronUp className="h-3.5 w-3.5" />
                                Hide Details
                              </>
                            ) : order.status === "cancelled" ? (
                              <>
                                <Eye className="h-3.5 w-3.5 text-muted-foreground" />
                                View Details
                                <ChevronDown className="h-3 w-3 opacity-60" />
                              </>
                            ) : (
                              <>
                                <Send className="h-3.5 w-3.5 text-primary" />
                                Review & Send
                                <ChevronDown className="h-3 w-3 opacity-60" />
                              </>
                            )}
                          </Button>
                        </TableCell>
                      </TableRow>

                      {/* Expandable Order Details Panel Matching User PDF Design */}
                      {isExpanded && (
                        <TableRow className="bg-slate-50/70 dark:bg-slate-900/70 hover:bg-slate-50/70">
                          <TableCell colSpan={9} className="p-3 sm:p-5">
                            {(() => {
                              const target = getGroupsForOrder(order);
                              return (
                                <OrderDetailDispatchCard
                                  order={order}
                                  driverGroups={target.groups}
                                  serviceCategoryName={target.serviceCategory}
                                  onOrderUpdated={() => {
                                    fetchOrders();
                                  }}
                                  onClose={() => setExpandedOrderId(null)}
                                />
                              );
                            })()}
                          </TableCell>
                        </TableRow>
                      )}
                    </React.Fragment>
                  );
                })}
              </TableBody>
            </Table>
          </div>
          </>
        )}

        {/* Live Broadcast Queue Status Modal */}
        <OrderBroadcastStatusModal
          orderCode={broadcastStatusOrderCode}
          isOpen={!!broadcastStatusOrderCode}
          onClose={() => setBroadcastStatusOrderCode(null)}
        />

        {/* 3-Way Confirmation Modal Triggered from Table Row */}
        {confirmModalOrder && (
          <DriverAssignConfirmModal
            order={confirmModalOrder}
            isOpen={Boolean(confirmModalOrder)}
            onClose={() => setConfirmModalOrder(null)}
            onConfirmed={() => {
              setConfirmModalOrder(null);
              fetchOrders();
            }}
            driverGroups={getGroupsForOrder(confirmModalOrder).groups}
          />
        )}

        {/* Manual Order Creation Modal */}
        <CreateManualOrderModal
          isOpen={isCreateModalOpen}
          onClose={() => setIsCreateModalOpen(false)}
          onOrderCreated={() => {
            setExpandedOrderId(null);
            fetchOrders();
          }}
        />
      </CardContent>
    </Card>
  );
}
