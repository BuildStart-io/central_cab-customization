import DashboardLayout from "@/components/layout/DashboardLayout";
import LimitWarningBanner from "@/components/LimitWarningBanner";
import CabOrdersList from "@/components/cab/CabOrdersList";

export default function Orders() {
  return (
    <DashboardLayout>
      <div className="space-y-6">
        <LimitWarningBanner type="orders" />
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">Orders & Dispatch Center</h1>
          <p className="text-muted-foreground text-sm sm:text-base">
            Manage incoming customer ride bookings, rentals and driver hires
          </p>
        </div>

        <CabOrdersList />
      </div>
    </DashboardLayout>
  );
}
