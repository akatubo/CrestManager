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
import AddProperty from "@/pages/add-property";
import PropertyDetails from "@/pages/property-details";
import Maintenance from "@/pages/maintenance";
import TenantDashboard from "@/pages/tenant-dashboard";
import PayRent from "@/pages/pay-rent";
import SubmitMaintenance from "@/pages/submit-maintenance";
import TenantPayments from "@/pages/tenant-payments";
import TenantMessages from "@/pages/tenant-messages";
import TenantLease from "@/pages/tenant-lease";
import TenantProfile from "@/pages/tenant-profile";
import LandlordDashboard from "@/pages/landlord-dashboard";
import LandlordReports from "@/pages/landlord-reports";
import LandlordSettings from "@/pages/landlord-settings";
import ManagerDashboard from "@/pages/manager-dashboard";
import PropertyManagerMessages from "@/pages/property-manager-messages";
import MaintenanceStaffDashboard from "@/pages/maintenance-staff-dashboard";
import Notifications from "@/pages/notifications";
import Reports from "@/pages/reports";
import Tenants from "@/pages/tenants";
import WorkOrders from "@/pages/work-orders";
import Map from "@/pages/map"; 
import HistoryPage from "@/pages/history";
import AddUnit from "@/pages/add-unit";
import AddTenant from "@/pages/add-tenant";

function Router() {
  return (
    <Switch>
      <ProtectedRoute path="/" component={Dashboard} />
      <ProtectedRoute path="/properties" component={Properties} />
      <ProtectedRoute path="/add-property" component={AddProperty} />
      <ProtectedRoute path="/properties/:id" component={PropertyDetails} />
      <ProtectedRoute path="/maintenance" component={Maintenance} />
      <ProtectedRoute path="/tenant" component={TenantDashboard} />
      <ProtectedRoute path="/pay-rent" component={PayRent} />
      <ProtectedRoute path="/submit-maintenance" component={SubmitMaintenance} />
      <ProtectedRoute path="/tenant/payments" component={TenantPayments} />
      <ProtectedRoute path="/tenant/messages" component={TenantMessages} />
      <ProtectedRoute path="/tenant/lease" component={TenantLease} />
      <ProtectedRoute path="/tenant/profile" component={TenantProfile} />
      <ProtectedRoute path="/landlord" component={LandlordDashboard} />
      <ProtectedRoute path="/landlord/reports" component={LandlordReports} />
      <ProtectedRoute path="/landlord/settings" component={LandlordSettings} />
      <ProtectedRoute path="/manager" component={ManagerDashboard} />
      <ProtectedRoute path="/manager/messages" component={PropertyManagerMessages} />
      <ProtectedRoute path="/maintenance-staff" component={MaintenanceStaffDashboard} />
      <ProtectedRoute path="/notifications" component={Notifications} />
      <ProtectedRoute path="/reports" component={Reports} />
      <ProtectedRoute path="/tenants" component={Tenants} />
      <ProtectedRoute path="/work-orders" component={WorkOrders} />
      <ProtectedRoute path="/map" component={Map} />
      <ProtectedRoute path="/history" component={HistoryPage} />
      <ProtectedRoute path="/add-unit" component={AddUnit} />
      <ProtectedRoute path="/add-tenant" component={AddTenant} />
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
