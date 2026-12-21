import { useEffect, useState } from "react";
import { useNavigate, Link, useLocation } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { useRole } from "@/hooks/useRole";
import { useStaffAccess } from "@/hooks/useStaffAccess";
import { Button } from "@/components/ui/button";
import { 
  LayoutDashboard, 
  Package, 
  HelpCircle, 
  ShoppingCart, 
  Settings, 
  LogOut,
  MessageSquare,
  Menu,
  X,
  Shield,
  Users,
  Settings as SettingsIcon,
  MoreHorizontal,
  Target,
  Lock,
  Pin,
  PinOff,
  BrainCircuit
} from "lucide-react";
import { cn } from "@/lib/utils";
import buildstartLogo from "@/assets/buildstart-logo.png";
import { useIsMobile } from "@/hooks/use-mobile";
import { useEffectivePlan } from "@/hooks/useEffectivePlan";

const allBusinessNavItems = [
  { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard, permission: null },
  { href: "/dashboard/conversations", label: "Chats", icon: MessageSquare, permission: "conversations" },
  { href: "/dashboard/leads", label: "Leads", icon: Target, permission: "leads" },
  { href: "/dashboard/products", label: "Products", icon: Package, permission: "products" },
  { href: "/dashboard/faqs", label: "FAQs", icon: HelpCircle, permission: "faqs" },
  { href: "/dashboard/ai-training", label: "AI Training", icon: BrainCircuit, permission: "faqs" },
  { href: "/dashboard/orders", label: "Orders", icon: ShoppingCart, permission: "orders" },
  { href: "/dashboard/settings", label: "Settings", icon: Settings, permission: "settings" },
];

const adminNavItems = [
  { href: "/admin", label: "Admin", icon: Shield, permission: null },
  { href: "/admin/accounts", label: "Accounts", icon: Users, permission: null },
  { href: "/admin/settings", label: "Settings", icon: SettingsIcon, permission: null },
];

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  const navigate = useNavigate();
  const location = useLocation();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [isSidebarPinned, setIsSidebarPinned] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem("central_cab_sidebar_pinned");
      return saved === null ? true : saved === "true";
    } catch {
      return true;
    }
  });
  const [isSidebarHovered, setIsSidebarHovered] = useState(false);
  const isSidebarExpanded = isSidebarPinned || isSidebarHovered;

  const toggleSidebarPin = () => {
    setIsSidebarPinned((prev) => {
      const next = !prev;
      try {
        localStorage.setItem("central_cab_sidebar_pinned", String(next));
      } catch {}
      if (!next) setIsSidebarHovered(false);
      return next;
    });
  };
  const { isSuperAdmin, roleLoading } = useRole();
  const { isStaff, hasPermission, loading: staffLoading } = useStaffAccess();
  const { isGrowth } = useEffectivePlan();
  const isMobile = useIsMobile();

  useEffect(() => {
    const checkAuth = async () => {
      const { data: { user }, error } = await supabase.auth.getUser();
      if (error || !user) {
        await supabase.auth.signOut();
        navigate("/auth");
      }
    };
    checkAuth();

    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (!session) {
        navigate("/auth");
      }
    });

    return () => subscription.unsubscribe();
  }, [navigate]);

  const handleLogout = async () => {
    await supabase.auth.signOut();
    navigate("/auth");
  };

  const isAdminRoute = location.pathname.startsWith("/admin");

  // Filter nav items based on staff permissions
  const businessNavItems = allBusinessNavItems.filter(item => {
    if (!item.permission) return true; // Dashboard always visible
    if (!isStaff) return true; // Owners see everything
    // Staff only see settings if they have explicit permission, otherwise hide it
    return hasPermission(item.permission);
  });

  const navItems = isAdminRoute && isSuperAdmin ? adminNavItems : businessNavItems;

  // For mobile bottom nav, show max 5 items (4 main + more menu)
  const mobileNavItems = navItems.slice(0, 4);
  const mobileOverflowItems = navItems.slice(4);
  const [showMoreMenu, setShowMoreMenu] = useState(false);

  return (
    <div className="min-h-screen bg-background">
      {/* Mobile Header */}
      {isMobile && (
        <div className="flex items-center justify-between p-3 border-b bg-card sticky top-0 z-30">
          <div className="flex items-center gap-2">
            <img src={buildstartLogo} alt="BuildStart" className="h-6 w-6" />
            <span className="font-semibold text-sm">{isAdminRoute ? "Super Admin" : "BuildStart"}</span>
          </div>
          <Button variant="ghost" size="icon" className="h-8 w-8" onClick={handleLogout}>
            <LogOut className="h-4 w-4" />
          </Button>
        </div>
      )}

      <div className="flex">
        {/* Desktop Sidebar - collapsible with hover-expand & pin toggle */}
        {!isMobile && (
          <aside
            onMouseEnter={() => setIsSidebarHovered(true)}
            onMouseLeave={() => setIsSidebarHovered(false)}
            className={cn(
              "fixed inset-y-0 left-0 z-50 bg-card border-r transition-all duration-200 ease-in-out overflow-hidden",
              isSidebarExpanded ? "w-64" : "w-16",
              !isSidebarPinned && isSidebarHovered && "shadow-2xl"
            )}
          >
            <div className="flex flex-col h-full">
              <div
                className={cn(
                  "flex items-center border-b h-16 shrink-0 transition-all",
                  isSidebarExpanded ? "justify-between px-4" : "justify-center px-2"
                )}
              >
                <div className="flex items-center gap-2 min-w-0">
                  <img src={buildstartLogo} alt="BuildStart" className="h-7 w-7 shrink-0" />
                  {isSidebarExpanded && (
                    <span className="font-semibold text-lg truncate">
                      {isAdminRoute ? "Super Admin" : "BuildStart"}
                    </span>
                  )}
                </div>
                {isSidebarExpanded && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    onClick={toggleSidebarPin}
                    className={cn(
                      "h-7 w-7 shrink-0",
                      isSidebarPinned
                        ? "text-primary hover:bg-primary/10"
                        : "text-muted-foreground hover:text-foreground"
                    )}
                    title={isSidebarPinned ? "Unpin sidebar (auto-hide & expand on hover)" : "Pin sidebar open"}
                  >
                    {isSidebarPinned ? <Pin className="h-4 w-4" /> : <PinOff className="h-4 w-4" />}
                  </Button>
                )}
              </div>

              <nav className={cn("flex-1 space-y-1", isSidebarExpanded ? "p-3" : "p-2")}>
                {navItems.map((item) => {
                  const isActive = location.pathname === item.href;
                  return (
                    <Link
                      key={item.href}
                      to={item.href}
                      title={!isSidebarExpanded ? item.label : undefined}
                      className={cn(
                        "flex items-center rounded-lg text-sm font-medium transition-colors",
                        isSidebarExpanded ? "gap-3 px-3 py-2" : "justify-center p-2.5",
                        isActive
                          ? "bg-primary text-primary-foreground"
                          : "text-muted-foreground hover:bg-muted hover:text-foreground"
                      )}
                    >
                      <item.icon className="h-5 w-5 shrink-0" />
                      {isSidebarExpanded && (
                        <>
                          <span className="flex-1 truncate">{item.label}</span>
                          {item.href === "/dashboard/leads" && !isGrowth && (
                            <Lock className="h-3.5 w-3.5 opacity-70 shrink-0" />
                          )}
                        </>
                      )}
                    </Link>
                  );
                })}

                {!roleLoading && isSuperAdmin && (
                  <div className="pt-4 border-t mt-4">
                    <Link
                      to={isAdminRoute ? "/dashboard" : "/admin"}
                      title={!isSidebarExpanded ? (isAdminRoute ? "Business Dashboard" : "Super Admin") : undefined}
                      className={cn(
                        "flex items-center rounded-lg text-sm font-medium text-muted-foreground hover:bg-muted hover:text-foreground transition-colors",
                        isSidebarExpanded ? "gap-3 px-3 py-2" : "justify-center p-2.5"
                      )}
                    >
                      {isAdminRoute ? (
                        <>
                          <LayoutDashboard className="h-5 w-5 shrink-0" />
                          {isSidebarExpanded && <span className="truncate">Business Dashboard</span>}
                        </>
                      ) : (
                        <>
                          <Shield className="h-5 w-5 shrink-0" />
                          {isSidebarExpanded && <span className="truncate">Super Admin</span>}
                        </>
                      )}
                    </Link>
                  </div>
                )}
              </nav>

              <div className={cn("border-t space-y-2 shrink-0", isSidebarExpanded ? "p-4" : "p-2")}>
                <Button
                  variant="ghost"
                  className={cn(
                    "w-full text-muted-foreground hover:text-foreground",
                    isSidebarExpanded ? "justify-start" : "justify-center px-0"
                  )}
                  onClick={handleLogout}
                  title={!isSidebarExpanded ? "Logout" : undefined}
                >
                  <LogOut className={cn("h-5 w-5 shrink-0", isSidebarExpanded && "mr-3")} />
                  {isSidebarExpanded && <span>Logout</span>}
                </Button>
                {isSidebarExpanded && (
                  <p className="text-[10px] text-muted-foreground text-center truncate">
                    Powered by <a href="https://buildstart.io" target="_blank" rel="noopener noreferrer" className="text-primary hover:underline">BuildStart.io</a>
                  </p>
                )}
              </div>
            </div>
          </aside>
        )}

        {/* Main Content */}
        <main className={cn(
          "flex-1 min-w-0 overflow-x-hidden min-h-screen transition-all duration-200",
          isMobile ? "p-3 pb-24" : isSidebarPinned ? "p-6 lg:ml-64" : "p-6 ml-16"
        )}>
          {children}
        </main>
      </div>

      {/* Mobile Bottom Navigation */}
      {isMobile && (
        <>
          {/* More menu overlay */}
          {showMoreMenu && (
            <div className="fixed inset-0 z-40" onClick={() => setShowMoreMenu(false)}>
              <div className="absolute bottom-16 left-0 right-0 bg-card border-t rounded-t-xl shadow-lg p-2 space-y-1"
                onClick={(e) => e.stopPropagation()}
              >
                {mobileOverflowItems.map((item) => {
                  const isActive = location.pathname === item.href;
                  return (
                    <Link
                      key={item.href}
                      to={item.href}
                      onClick={() => setShowMoreMenu(false)}
                      className={cn(
                        "flex items-center gap-3 px-4 py-3 rounded-lg text-sm font-medium transition-colors",
                        isActive
                          ? "bg-primary text-primary-foreground"
                          : "text-muted-foreground hover:bg-muted hover:text-foreground"
                      )}
                    >
                      <item.icon className="h-5 w-5" />
                      {item.label}
                    </Link>
                  );
                })}

                {/* Admin/Business toggle */}
                {!roleLoading && isSuperAdmin && (
                  <Link
                    to={isAdminRoute ? "/dashboard" : "/admin"}
                    onClick={() => setShowMoreMenu(false)}
                    className="flex items-center gap-3 px-4 py-3 rounded-lg text-sm font-medium text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
                  >
                    {isAdminRoute ? (
                      <>
                        <LayoutDashboard className="h-5 w-5" />
                        Business Dashboard
                      </>
                    ) : (
                      <>
                        <Shield className="h-5 w-5" />
                        Super Admin
                      </>
                    )}
                  </Link>
                )}
              </div>
            </div>
          )}

          {/* Bottom bar */}
          <nav className="fixed bottom-0 left-0 right-0 z-40 bg-card border-t flex items-center justify-around py-1 safe-bottom">
            {mobileNavItems.map((item) => {
              const isActive = location.pathname === item.href;
              return (
                <Link
                  key={item.href}
                  to={item.href}
                  className={cn(
                    "flex flex-col items-center gap-0.5 px-2 py-1.5 rounded-lg text-[10px] font-medium transition-colors min-w-[56px]",
                    isActive
                      ? "text-primary"
                      : "text-muted-foreground"
                  )}
                >
                  <item.icon className={cn("h-5 w-5", isActive && "stroke-[2.5]")} />
                  {item.label}
                </Link>
              );
            })}

            {/* More button (only if overflow items exist or admin toggle needed) */}
            {(mobileOverflowItems.length > 0 || (!roleLoading && isSuperAdmin)) && (
              <button
                onClick={() => setShowMoreMenu(!showMoreMenu)}
                className={cn(
                  "flex flex-col items-center gap-0.5 px-2 py-1.5 rounded-lg text-[10px] font-medium transition-colors min-w-[56px]",
                  showMoreMenu ? "text-primary" : "text-muted-foreground"
                )}
              >
                <MoreHorizontal className="h-5 w-5" />
                More
              </button>
            )}
          </nav>
        </>
      )}
    </div>
  );
}
