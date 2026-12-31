import { useLocation } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { ArrowLeft, Bell } from "lucide-react";
import { cn } from "@/lib/utils";
import type { Notification } from "@shared/schema";
import CowrisLogo from "@/assets/cowris-logo.jpg";

interface HeaderProps {
  title: string;
  subtitle?: string;
  showBack?: boolean;
  showNotifications?: boolean;
  bgColor?: string;
  action?: React.ReactNode;
}

export function Header({ 
  title, 
  subtitle, 
  showBack = false, 
  showNotifications = false,
  bgColor = "bg-primary",
  action 
}: HeaderProps) {
  const [, setLocation] = useLocation();

  const { data: notifications = [] } = useQuery<Notification[]>({
    queryKey: ["/api/notifications"],
    enabled: showNotifications,
  });

  const unreadCount = notifications.filter(n => !n.isRead).length;

  const handleBack = () => {
    // Opened straight from a notification or the home screen: nothing to go back to.
    if (window.history.length > 1) window.history.back();
    else setLocation("/");
  };

  const handleNotifications = () => {
    setLocation("/notifications");
  };

  return (
    <header className={cn(
      "text-white px-5 py-4 md:px-8 md:py-5 flex items-center justify-between",
      bgColor
    )}>
      <div className="flex items-center">
        {showBack && (
          <Button
            variant="ghost"
            size="sm"
            onClick={handleBack}
            aria-label="Back"
            className="text-white hover:bg-white/20 mr-3 p-2"
          >
            <ArrowLeft className="w-4 h-4" />
          </Button>
        )}
        <div className="flex items-center">
          <img 
            src={CowrisLogo} 
            alt="CrestManager" 
            className="h-9 w-auto mr-3 rounded-lg"
          />
          <div>
            <h1 className="text-lg md:text-xl font-semibold tracking-tight">{title}</h1>
            {subtitle && (
              <p className={cn(
                "text-sm opacity-90",
                bgColor === "bg-manager" && "text-blue-100",
                bgColor === "bg-tenant" && "text-green-100",
                bgColor === "bg-maintenance" && "text-orange-100",
                bgColor === "bg-landlord" && "text-yellow-100"
              )}>
                {subtitle}
              </p>
            )}
          </div>
        </div>
      </div>
      
      <div className="flex items-center space-x-2">
        {action}
        {showNotifications && (
          <Button
            variant="ghost"
            size="sm"
            onClick={handleNotifications}
            aria-label="Notifications"
            className="text-white hover:bg-white/20 relative p-2"
          >
            <Bell className="w-5 h-5" />
            {unreadCount > 0 && (
              <Badge className="absolute -top-1 -right-1 bg-destructive text-white text-xs w-5 h-5 flex items-center justify-center p-0 min-w-[20px]">
                {unreadCount > 99 ? "99+" : unreadCount}
              </Badge>
            )}
          </Button>
        )}
      </div>
    </header>
  );
}
