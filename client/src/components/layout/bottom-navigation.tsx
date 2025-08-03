import { Link, useLocation } from "wouter";
import { cn } from "@/lib/utils";
import { 
  Home, 
  Building, 
  Users, 
  Wrench, 
  BarChart3, 
  CreditCard, 
  MessageCircle, 
  ClipboardList,
  Map,
  History,
  Settings
} from "lucide-react";

interface BottomNavigationProps {
  role: string;
  active: string;
}

export function BottomNavigation({ role, active }: BottomNavigationProps) {
  const [location] = useLocation();

  const getNavigationItems = () => {
    switch (role) {
      case "property_manager":
        return [
          { id: "dashboard", label: "Dashboard", icon: Home, href: "/" },
          { id: "properties", label: "Properties", icon: Building, href: "/properties" },
          { id: "tenants", label: "Tenants", icon: Users, href: "/tenants" },
          { id: "maintenance", label: "Maintenance", icon: Wrench, href: "/maintenance" },
          { id: "reports", label: "Reports", icon: BarChart3, href: "/reports" },
        ];
      
      case "tenant":
        return [
          { id: "home", label: "Home", icon: Home, href: "/tenant" },
          { id: "payments", label: "Payments", icon: CreditCard, href: "/tenant/payments" },
          { id: "maintenance", label: "Maintenance", icon: Wrench, href: "/submit-maintenance" },
          { id: "profile", label: "Profile", icon: Settings, href: "/tenant/profile" },
        ];
      
      case "maintenance_staff":
        return [
          { id: "dashboard", label: "Dashboard", icon: Home, href: "/maintenance-staff" },
          { id: "work-orders", label: "Work Orders", icon: ClipboardList, href: "/work-orders" },
          { id: "map", label: "Map", icon: Map, href: "/map" },
          { id: "history", label: "History", icon: History, href: "/history" },
        ];
      
      case "landlord":
        return [
          { id: "dashboard", label: "Dashboard", icon: Home, href: "/landlord" },
          { id: "properties", label: "Properties", icon: Building, href: "/properties" },
          { id: "reports", label: "Reports", icon: BarChart3, href: "/landlord/reports" },
          { id: "settings", label: "Settings", icon: Settings, href: "/landlord/settings" },
        ];
      
      default:
        return [];
    }
  };

  const getRoleColor = () => {
    switch (role) {
      case "property_manager":
        return "bg-manager";
      case "tenant":
        return "bg-tenant";
      case "maintenance_staff":
        return "bg-maintenance";
      case "landlord":
        return "bg-landlord";
      default:
        return "bg-primary";
    }
  };

  const navigationItems = getNavigationItems();

  if (navigationItems.length === 0) {
    return null;
  }

  return (
    <nav className="fixed bottom-0 left-1/2 transform -translate-x-1/2 max-w-md w-full bg-white border-t border-gray-200">
      <div className="flex">
        {navigationItems.map((item) => {
          const Icon = item.icon;
          const isActive = active === item.id || location === item.href;
          
          return (
            <Link key={item.id} href={item.href} className="flex-1">
              <button
                className={cn(
                  "flex-1 py-3 px-4 text-center transition-colors",
                  isActive
                    ? `${getRoleColor()} text-white`
                    : "text-gray-600 hover:bg-gray-50"
                )}
              >
                <Icon className="w-5 h-5 mx-auto mb-1" />
                <span className="text-xs block">{item.label}</span>
              </button>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
