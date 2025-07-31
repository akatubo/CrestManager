import { useAuth } from "@/hooks/use-auth";
import { useLocation } from "wouter";
import { useEffect } from "react";

export default function Dashboard() {
  const { user } = useAuth();
  const [, setLocation] = useLocation();

  useEffect(() => {
    if (user) {
      // Route to role-specific dashboard
      switch (user.role) {
        case "property_manager":
          setLocation("/manager");
          break;
        case "tenant":
          setLocation("/tenant");
          break;
        case "maintenance_staff":
          setLocation("/maintenance-staff");
          break;
        case "landlord":
          setLocation("/landlord");
          break;
        default:
          setLocation("/tenant");
      }
    }
  }, [user, setLocation]);

  return (
    <div className="min-h-screen flex items-center justify-center">
      <div className="text-center">
        <div className="animate-spin w-8 h-8 border-4 border-primary border-t-transparent rounded-full mx-auto mb-4" />
        <p className="text-gray-600">Redirecting to your dashboard...</p>
      </div>
    </div>
  );
}
