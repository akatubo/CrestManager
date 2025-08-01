import { Switch, Route } from "wouter";
import { queryClient } from "./lib/queryClient";
import { QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { AuthProvider } from "@/hooks/use-auth";
import { ProtectedRoute } from "./lib/protected-route";
import NotFound from "@/pages/not-found";
import AuthPage from "@/pages/auth-page";
import Dashboard from "@/pages/dashboard";
import Properties from "@/pages/properties";
import PropertyDetails from "@/pages/property-details";
import Maintenance from "@/pages/maintenance";
import TenantDashboard from "@/pages/tenant-dashboard";
import PayRent from "@/pages/pay-rent";
import SubmitMaintenance from "@/pages/submit-maintenance";
import LandlordDashboard from "@/pages/landlord-dashboard";
import ManagerDashboard from "@/pages/manager-dashboard";
import MaintenanceStaffDashboard from "@/pages/maintenance-staff-dashboard";
import Notifications from "@/pages/notifications";

function Router() {
  return (
    <Switch>
      <ProtectedRoute path="/" component={Dashboard} />
      <ProtectedRoute path="/properties" component={Properties} />
      <ProtectedRoute path="/properties/:id" component={PropertyDetails} />
      <ProtectedRoute path="/maintenance" component={Maintenance} />
      <ProtectedRoute path="/tenant" component={TenantDashboard} />
      <ProtectedRoute path="/pay-rent" component={PayRent} />
      <ProtectedRoute path="/submit-maintenance" component={SubmitMaintenance} />
      <ProtectedRoute path="/landlord" component={LandlordDashboard} />
      <ProtectedRoute path="/manager" component={ManagerDashboard} />
      <ProtectedRoute path="/maintenance-staff" component={MaintenanceStaffDashboard} />
      <ProtectedRoute path="/notifications" component={Notifications} />
      <Route path="/auth" component={AuthPage} />
      <Route component={NotFound} />
    </Switch>
  );
}

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <TooltipProvider>
          <Toaster />
          <Router />
        </TooltipProvider>
      </AuthProvider>
    </QueryClientProvider>
  );
}

export default App;
