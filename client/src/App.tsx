import { Switch, Route } from "wouter";
import { queryClient } from "./lib/queryClient";
import { QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { AuthProvider } from "@/hooks/use-auth";
import { ProtectedRoute } from "./lib/protected-route";
import { AppStatus } from "@/components/layout/app-status";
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
import Financials from "@/pages/financials";
import KycVerification from "@/pages/kyc-verification";
import KycReview from "@/pages/kyc-review";
import Agreements from "@/pages/agreements";
import RentSchedule from "@/pages/rent-schedule";
import Balances from "@/pages/balances";
import StatementPage, { FeeInvoicePage } from "@/pages/statement";
import Shortlets from "@/pages/shortlets";
import { BookingPage, NewBooking } from "@/pages/shortlet-booking";
import ShortletUnit from "@/pages/shortlet-unit";
import ShortletReports from "@/pages/shortlet-reports";
import Hotels from "@/pages/hotels";
import HotelPage from "@/pages/hotel";
import HotelDay from "@/pages/hotel-day";
import HotelPayoutPage from "@/pages/hotel-payout";
import HotelReports from "@/pages/hotel-reports";
import Renewals from "@/pages/renewals";
import RenewLease from "@/pages/renew-lease";
import RenewalPage from "@/pages/renewal";
import Checks from "@/pages/checks";
import Account from "@/pages/account";
import TeamHome from "@/pages/team";
import TeamMemberPage from "@/pages/team-member";
import TeamPortfolios from "@/pages/team-portfolios";
import TeamProperties from "@/pages/team-properties";
import { TeamActivity, TeamWorkload } from "@/pages/team-oversight";
import { ForgotPassword, ResetPassword } from "@/pages/reset-password";

function Router() {
  return (
    <Switch>
      <ProtectedRoute path="/" component={Dashboard} />
      <ProtectedRoute path="/properties" component={Properties} allowedRoles={["property_manager", "landlord"]} />
      <ProtectedRoute path="/add-property" component={AddProperty} allowedRoles={["property_manager", "landlord"]} />
      <ProtectedRoute path="/properties/:id" component={PropertyDetails} allowedRoles={["property_manager", "landlord"]} />
      <ProtectedRoute path="/maintenance" component={Maintenance} allowedRoles={["property_manager", "landlord"]} />
      <ProtectedRoute path="/tenant" component={TenantDashboard} allowedRoles={["tenant"]} />
      <ProtectedRoute path="/pay-rent" component={PayRent} allowedRoles={["tenant"]} />
      <ProtectedRoute path="/financials" component={Financials} allowedRoles={["property_manager", "landlord"]} />
      <ProtectedRoute path="/submit-maintenance" component={SubmitMaintenance} allowedRoles={["tenant"]} />
      <ProtectedRoute path="/tenant/payments" component={TenantPayments} allowedRoles={["tenant"]} />
      <ProtectedRoute path="/tenant/messages" component={TenantMessages} allowedRoles={["tenant"]} />
      <ProtectedRoute path="/tenant/lease" component={TenantLease} allowedRoles={["tenant"]} />
      <ProtectedRoute path="/tenant/profile" component={TenantProfile} allowedRoles={["tenant"]} />
      <ProtectedRoute path="/landlord" component={LandlordDashboard} allowedRoles={["landlord"]} />
      <ProtectedRoute path="/landlord/reports" component={LandlordReports} allowedRoles={["landlord"]} />
      <ProtectedRoute path="/landlord/settings" component={LandlordSettings} allowedRoles={["landlord"]} />
      <ProtectedRoute path="/manager" component={ManagerDashboard} allowedRoles={["property_manager"]} />
      <ProtectedRoute path="/manager/messages" component={PropertyManagerMessages} allowedRoles={["property_manager"]} />
      <ProtectedRoute path="/maintenance-staff" component={MaintenanceStaffDashboard} allowedRoles={["maintenance_staff"]} />
      <ProtectedRoute path="/notifications" component={Notifications} />
      <ProtectedRoute path="/reports" component={Reports} allowedRoles={["property_manager"]} />
      <ProtectedRoute path="/tenants" component={Tenants} allowedRoles={["property_manager", "landlord"]} />
      <ProtectedRoute path="/work-orders" component={WorkOrders} allowedRoles={["maintenance_staff"]} />
      <ProtectedRoute path="/map" component={Map} allowedRoles={["maintenance_staff"]} />
      <ProtectedRoute path="/history" component={HistoryPage} allowedRoles={["maintenance_staff"]} />
      <ProtectedRoute path="/add-unit" component={AddUnit} allowedRoles={["property_manager", "landlord"]} />
      <ProtectedRoute path="/add-tenant" component={AddTenant} allowedRoles={["property_manager", "landlord"]} />
      <ProtectedRoute path="/kyc-verification" component={KycVerification} allowedRoles={["tenant", "maintenance_staff"]} />
      <ProtectedRoute path="/kyc-review" component={KycReview} allowedRoles={["property_manager", "landlord"]} />
      <ProtectedRoute path="/agreements" component={Agreements} allowedRoles={["property_manager", "landlord"]} />
      <ProtectedRoute path="/rent-schedule" component={RentSchedule} allowedRoles={["property_manager", "landlord"]} />
      <ProtectedRoute path="/balances" component={Balances} allowedRoles={["property_manager", "landlord"]} />
      <ProtectedRoute path="/statement" component={StatementPage} allowedRoles={["property_manager", "landlord"]} />
      <ProtectedRoute path="/fee-invoices/:id" component={FeeInvoicePage} allowedRoles={["property_manager", "landlord"]} />
      <ProtectedRoute path="/shortlets" component={Shortlets} allowedRoles={["property_manager", "landlord"]} />
      <ProtectedRoute path="/shortlets/new" component={NewBooking} allowedRoles={["property_manager", "landlord"]} />
      <ProtectedRoute path="/shortlets/reports" component={ShortletReports} allowedRoles={["property_manager", "landlord"]} />
      <ProtectedRoute path="/shortlets/bookings/:id" component={BookingPage} allowedRoles={["property_manager", "landlord"]} />
      <ProtectedRoute path="/shortlets/units/:id" component={ShortletUnit} allowedRoles={["property_manager", "landlord"]} />
      <ProtectedRoute path="/hotels" component={Hotels} allowedRoles={["property_manager", "landlord"]} />
      <ProtectedRoute path="/hotels/:id" component={HotelPage} allowedRoles={["property_manager", "landlord"]} />
      <ProtectedRoute path="/hotels/:id/day" component={HotelDay} allowedRoles={["property_manager", "landlord"]} />
      <ProtectedRoute path="/hotels/:id/payout" component={HotelPayoutPage} allowedRoles={["property_manager", "landlord"]} />
      <ProtectedRoute path="/hotels/:id/reports" component={HotelReports} allowedRoles={["property_manager", "landlord"]} />
      <ProtectedRoute path="/renewals" component={Renewals} allowedRoles={["property_manager", "landlord"]} />
      <ProtectedRoute path="/renewals/new/:leaseId" component={RenewLease} allowedRoles={["property_manager", "landlord"]} />
      <ProtectedRoute path="/renewals/:id" component={RenewalPage} allowedRoles={["property_manager", "landlord", "tenant"]} />
      <ProtectedRoute path="/checks" component={Checks} allowedRoles={["property_manager"]} />
      <ProtectedRoute path="/account" component={Account} allowedRoles={["property_manager"]} />
      <ProtectedRoute path="/team" component={TeamHome} allowedRoles={["property_manager"]} />
      <ProtectedRoute path="/team/people/:id" component={TeamMemberPage} allowedRoles={["property_manager"]} />
      <ProtectedRoute path="/team/portfolios" component={TeamPortfolios} allowedRoles={["property_manager"]} />
      <ProtectedRoute path="/team/properties" component={TeamProperties} allowedRoles={["property_manager"]} />
      <ProtectedRoute path="/team/workload" component={TeamWorkload} allowedRoles={["property_manager"]} />
      <ProtectedRoute path="/team/activity" component={TeamActivity} allowedRoles={["property_manager"]} />
      <Route path="/auth" component={AuthPage} />
      <Route path="/forgot-password" component={ForgotPassword} />
      <Route path="/reset-password" component={ResetPassword} />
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
          <AppStatus />
          <Router />
        </TooltipProvider>
      </AuthProvider>
    </QueryClientProvider>
  );
}

export default App;
