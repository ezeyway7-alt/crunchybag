import {ChatWidget} from './components/common/ChatWidget';
import {useWebsiteTraffic} from './lib/useWebsiteTraffic';
import {ReceiptOrderTrackingPage} from "./components/customer/ReceiptOrderTrackingPage";
import React from "react";
import { AppProvider, useApp } from "./context/AppContext";
import { AuthProvider, useAuth } from "./context/AuthContext";
import { PortalHeader } from "./components/portal-nav/PortalHeader";
import { CustomerPortal } from "./components/customer/CustomerPortal";
const StaffPortal = React.lazy(() => import("./components/staff/StaffPortal").then(module => ({ default: module.StaffPortal })));
const KDSPortal = React.lazy(() => import("./components/kds/KDSPortal").then(module => ({ default: module.KDSPortal })));
const AdminPortal = React.lazy(() => import("./components/admin/AdminPortal").then(module => ({ default: module.AdminPortal })));
const WaiterPortal = React.lazy(() => import("./components/staff/WaiterPortal").then(module => ({ default: module.WaiterPortal })));
const RiderPortal = React.lazy(() => import("./components/staff/RiderPortal").then(module => ({ default: module.RiderPortal })));
const KioskPortal = React.lazy(() => import("./components/kiosk/KioskPortal").then(module => ({ default: module.KioskPortal })));
const TableQrPortal = React.lazy(() => import("./components/customer/TableQrPortal").then(module => ({ default: module.TableQrPortal })));
const WhatsAppTablePortal = React.lazy(() => import("./components/customer/WhatsAppTablePortal").then(module => ({ default: module.WhatsAppTablePortal })));
const TvOrderDisplayPortal = React.lazy(() => import("./components/tv/TvOrderDisplayPortal").then(module => ({ default: module.TvOrderDisplayPortal })));
import { UnifiedLoginModal } from "./components/auth/UnifiedLoginModal";
import { ToastContainer } from "./components/common/ToastContainer";

const AppContent: React.FC = () => {
  const {
    activePortal,
    currentOutlet,
    setActivePortal,
    isTableOrderMode,
    setIsTableOrderMode,
    toasts,
    removeToast,
  } = useApp();

  const {
    authUser,
    isAuthenticated,
    isLoading: isAuthLoading,
    isLoginModalOpen,
    closeLoginModal,
  } = useAuth();

  // Track URL route for clean deep-linking
  const [currentPath, setCurrentPath] = React.useState<string>(() => {
    if (typeof window !== "undefined") {
      return window.location.pathname.toLowerCase().replace(/\/+$/, "") || "/";
    }
    return "/";
  });

  React.useEffect(() => {
    const handleLocationChange = () => {
      if (typeof window !== "undefined") {
        const path = window.location.pathname.toLowerCase().replace(/\/+$/, "") || "/";
        setCurrentPath(path);
      }
    };

    window.addEventListener("popstate", handleLocationChange);
    window.addEventListener("hashchange", handleLocationChange);
    return () => {
      window.removeEventListener("popstate", handleLocationChange);
      window.removeEventListener("hashchange", handleLocationChange);
    };
  }, []);

  // Enforce permanent dark theme across all mobile and desktop browsers
  React.useEffect(() => {
    document.documentElement.classList.add("dark");
    document.documentElement.setAttribute("data-theme", "dark");
    document.documentElement.style.colorScheme = "dark";
    document.documentElement.style.backgroundColor = "#09090b";
    document.body.classList.add("dark");
    document.body.style.colorScheme = "dark";
    document.body.style.backgroundColor = "#09090b";
  }, []);

  useWebsiteTraffic(currentPath,String(currentOutlet?.id || ''),activePortal,!!authUser && authUser.role!=='CUSTOMER');

  // Route classifications
  const isLoginRoute =
    currentPath === "/admin-login" ||
    currentPath.startsWith("/admin-login") ||
    currentPath === "/login" ||
    currentPath.startsWith("/login") ||
    currentPath === "/admin/login" ||
    currentPath.startsWith("/admin/login");

  const tabQueryParam = typeof window !== "undefined" ? new URLSearchParams(window.location.search).get("tab") : null;
  const hasAdminTabParam =
    Boolean(tabQueryParam &&
    [
      "overview",
      "pos_orders",
      "billing",
      "kitchen",
      "inventory",
      "daybook",
      "menu",
      "loyalty",
      "employees",
      "organization",
      "logs",
    ].includes(tabQueryParam));

  // All administrative manager and superadmin routes lead directly to the full Admin Dashboard (AdminPortal)
  const isAdminRoute =
    (currentPath === "/admin" ||
      (currentPath.startsWith("/admin") &&
        currentPath !== "/admin-login" &&
        !currentPath.startsWith("/admin-login") &&
        currentPath !== "/admin/login" &&
        !currentPath.startsWith("/admin/login")) ||
      currentPath === "/admin-portal" ||
      currentPath.startsWith("/admin-portal") ||
      currentPath === "/superadmin" ||
      currentPath.startsWith("/superadmin") ||
      currentPath === "/brand/dashboard" ||
      currentPath.startsWith("/brand") ||
      currentPath === "/outlet/dashboard" ||
      currentPath.startsWith("/outlet") ||
      currentPath === "/dashboard" ||
      currentPath.startsWith("/dashboard") ||
      activePortal === "admin" ||
      hasAdminTabParam) &&
    !isLoginRoute;

  const isPosRoute = currentPath === "/pos" || currentPath.startsWith("/pos") || activePortal === "staff";
  const isKdsRoute = currentPath === "/kds" || currentPath.startsWith("/kds") || activePortal === "kitchen";
  const isWaiterRoute = currentPath === "/waiter" || currentPath.startsWith("/waiter");
  const isRiderRoute = currentPath === "/rider" || currentPath.startsWith("/rider");

  const isProtectedRoleRoute =
    isAdminRoute ||
    isPosRoute ||
    isKdsRoute ||
    isWaiterRoute ||
    isRiderRoute;

  React.useEffect(() => {
    if (isAdminRoute && activePortal !== "admin") {
      setActivePortal("admin");
    }
  }, [isAdminRoute, activePortal, setActivePortal]);

  // 1. Direct Login Page route (/admin-login, /admin/login, or /login)
  if (currentPath === "/track") return <ReceiptOrderTrackingPage/>;

  if (isLoginRoute) {
    if (isAuthenticated) {
      if (typeof window !== "undefined") {
        const searchParams = new URLSearchParams(window.location.search);
        let nextUrl = searchParams.get("next");
        const tabParam = searchParams.get("tab");
        if (nextUrl) {
          try { nextUrl = decodeURIComponent(nextUrl); } catch {}
          if (tabParam && !nextUrl.includes("tab=")) {
            nextUrl += (nextUrl.includes("?") ? "&" : "?") + `tab=${encodeURIComponent(tabParam)}`;
          }
        } else if (tabParam) {
          nextUrl = `/admin?tab=${encodeURIComponent(tabParam)}`;
        } else {
          nextUrl = "/admin";
        }
        window.history.replaceState(null, "", nextUrl);
        window.dispatchEvent(new PopStateEvent("popstate"));
      }
      return null;
    }
    return (
      <div className="min-h-screen bg-[#09090b] text-zinc-100 antialiased selection:bg-amber-500 selection:text-black">
        <UnifiedLoginModal
          fullPage={true}
          onClose={() => {
            if (typeof window !== "undefined") {
              window.history.pushState(null, "", "/");
              window.dispatchEvent(new PopStateEvent("popstate"));
              setCurrentPath("/");
            }
          }}
        />
        <ToastContainer toasts={toasts} onClose={removeToast} />
      </div>
    );
  }

  // 2. Protected routes guard: Wait for session verification on page refresh without flickering login modal
  if (isProtectedRoleRoute && isAuthLoading && !authUser) {
    return (
      <div className="min-h-screen bg-[#09090b] flex items-center justify-center text-zinc-100">
        <div className="flex flex-col items-center gap-3">
          <div className="w-8 h-8 border-2 border-amber-500 border-t-transparent rounded-full animate-spin" />
          <p className="text-xs uppercase tracking-widest text-zinc-400 font-mono">Restoring Crunchy Session...</p>
        </div>
      </div>
    );
  }

  // If user accesses staff/admin portal while logged out, show Login screen
  if (isProtectedRoleRoute && !isAuthenticated) {
    return (
      <div className="min-h-screen bg-[#09090b] text-zinc-100 antialiased selection:bg-amber-500 selection:text-black">
        <UnifiedLoginModal
          fullPage={true}
          onClose={() => {
            if (typeof window !== "undefined") {
              window.history.pushState(null, "", "/menu");
              window.dispatchEvent(new PopStateEvent("popstate"));
              setCurrentPath("/menu");
            }
          }}
        />
        <ToastContainer toasts={toasts} onClose={removeToast} />
      </div>
    );
  }

  // 3. Admin & Manager Portal (/admin, /superadmin, /brand/dashboard, /outlet/dashboard, /dashboard)
  if (isAdminRoute) {
    return (
      <div className="min-h-screen bg-[#09090b] text-zinc-100 antialiased selection:bg-amber-500 selection:text-black">
        <AdminPortal />
        <ToastContainer toasts={toasts} onClose={removeToast} />
      </div>
    );
  }

  // 6. Cashier POS Counter (/pos)
  if (isPosRoute) {
    return (
      <div className="min-h-screen bg-[#09090b] text-zinc-100 antialiased selection:bg-amber-500 selection:text-black">
        <StaffPortal />
        <ToastContainer toasts={toasts} onClose={removeToast} />
      </div>
    );
  }

  // 7. Chef KDS Kitchen Station (/kds)
  if (isKdsRoute) {
    return (
      <div className="min-h-screen bg-[#09090b] text-zinc-100 antialiased selection:bg-amber-500 selection:text-black">
        <KDSPortal />
        <ToastContainer toasts={toasts} onClose={removeToast} />
      </div>
    );
  }

  // 8. Waiter Portal (/waiter)
  if (isWaiterRoute) {
    return (
      <div className="min-h-screen bg-[#09090b] text-zinc-100 antialiased selection:bg-amber-500 selection:text-black">
        <WaiterPortal />
        <ToastContainer toasts={toasts} onClose={removeToast} />
      </div>
    );
  }

  // 9. Delivery Rider Portal (/rider)
  if (isRiderRoute) {
    return (
      <div className="min-h-screen bg-[#09090b] text-zinc-100 antialiased selection:bg-amber-500 selection:text-black">
        <RiderPortal />
        <ToastContainer toasts={toasts} onClose={removeToast} />
      </div>
    );
  }

  // 10. TV Big Screen / Order Status Display mode
  if (activePortal === "tv" || currentPath === "/tv") {
    return (
      <div className="min-h-screen bg-[#060709] text-white antialiased select-none">
        <TvOrderDisplayPortal onClose={() => setActivePortal("customer")} />
        <ToastContainer toasts={toasts} onClose={removeToast} />
      </div>
    );
  }

  // 11. TABLE-QR mode (scanned table QR code on phone)
  if (activePortal === "table-qr" || isTableOrderMode || currentPath === "/table-qr") {
    return (
      <div className="min-h-screen w-full max-w-full bg-[#09090C] text-white antialiased">
        <TableQrPortal
          onClose={() => {
            setIsTableOrderMode(false);
            setActivePortal("customer");
          }}
        />
        <ToastContainer toasts={toasts} onClose={removeToast} />
      </div>
    );
  }

  // 12. KIOSK mode
  if (activePortal === "kiosk" || currentPath === "/kiosk") {
    return (
      <div className="min-h-screen bg-[#0A0A0C] text-white antialiased select-none">
        <KioskPortal />
        <ToastContainer toasts={toasts} onClose={removeToast} />
      </div>
    );
  }

  // 13. Default Customer Storefront & Menu (/menu or /)
  return (
    <div className="min-h-screen bg-[#09090b] text-zinc-100 antialiased selection:bg-amber-500 selection:text-black">
      <PortalHeader />
      <CustomerPortal />

      {/* Popup Login Modal triggered by footer admin button or login action */}
      <UnifiedLoginModal
        isOpen={isLoginModalOpen}
        onClose={closeLoginModal}
      />

      <ToastContainer toasts={toasts} onClose={removeToast} />
    </div>
  );
};

export default function App() {
  if (typeof window !== 'undefined' && window.location.pathname.replace(/\/+$/, '') === '/whatsapp-table') {
    return <React.Suspense fallback={<div role="status" className="p-8 text-zinc-300">Loading table menu…</div>}><WhatsAppTablePortal /></React.Suspense>;
  }
  return (
    <AuthProvider>
      <AppProvider>
        <React.Suspense fallback={<div role="status" className="p-8 text-zinc-300">Loading?</div>}>
          <AppContent />
        </React.Suspense>
        <ChatWidget />
      </AppProvider>
    </AuthProvider>
  );
}
