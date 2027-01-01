import { Switch, Route } from "wouter";
import { queryClient } from "./lib/queryClient";
import { QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { AuthProvider } from "@/hooks/use-auth";
import { ProtectedRoute } from "./lib/protected-route";
import { AppShell } from "@/components/layout/app-shell";
import { PageBoundary, page } from "@/components/app/page-loading";
import NotFound from "@/pages/not-found";
// Each page is fetched when it is first opened, so the app starts quickly on a
// weak connection.
const AuthPage = page(() => import("./pages/auth-page"));
const Dashboard = page(() => import("./pages/dashboard"));
const Properties = page(() => import("./pages/properties"));
const AddProperty = page(() => import("./pages/add-property"));
const PropertyDetails = page(() => import("./pages/property-details"));
const Maintenance = page(() => import("./pages/maintenance"));
const TenantDashboard = page(() => import("./pages/tenant-dashboard"));
const PayRent = page(() => import("./pages/pay-rent"));
const SubmitMaintenance = page(() => import("./pages/submit-maintenance"));
const TenantPayments = page(() => import("./pages/tenant-payments"));
const TenantMessages = page(() => import("./pages/tenant-messages"));
const TenantLease = page(() => import("./pages/tenant-lease"));
const TenantProfile = page(() => import("./pages/tenant-profile"));
const LandlordDashboard = page(() => import("./pages/landlord-dashboard"));
const ManagerDashboard = page(() => import("./pages/manager-dashboard"));
const PropertyManagerMessages = page(() => import("./pages/property-manager-messages"));
const MaintenanceStaffDashboard = page(() => import("./pages/maintenance-staff-dashboard"));
const Notifications = page(() => import("./pages/notifications"));
const Reports = page(() => import("./pages/reports"));
const Tenants = page(() => import("./pages/tenants"));
const WorkOrders = page(() => import("./pages/work-orders"));
const Map = page(() => import("./pages/map"));
const HistoryPage = page(() => import("./pages/history"));
const AddUnit = page(() => import("./pages/add-unit"));
const AddTenant = page(() => import("./pages/add-tenant"));
const Applicants = page(() => import("./pages/applicants"));
const ApplicantPage = page(() => import("./pages/applicant"));
const Apply = page(() => import("./pages/apply"));
const Financials = page(() => import("./pages/financials"));
const KycVerification = page(() => import("./pages/kyc-verification"));
const KycReview = page(() => import("./pages/kyc-review"));
const Agreements = page(() => import("./pages/agreements"));
const RentSchedule = page(() => import("./pages/rent-schedule"));
const Balances = page(() => import("./pages/balances"));
const StatementPage = page(() => import("./pages/statement"));
const FeeInvoicePage = page(() => import("./pages/statement").then((file) => ({ default: file.FeeInvoicePage })));
const Shortlets = page(() => import("./pages/shortlets"));
const BookingPage = page(() => import("./pages/shortlet-booking").then((file) => ({ default: file.BookingPage })));
const NewBooking = page(() => import("./pages/shortlet-booking").then((file) => ({ default: file.NewBooking })));
const ShortletUnit = page(() => import("./pages/shortlet-unit"));
const ShortletReports = page(() => import("./pages/shortlet-reports"));
const Hotels = page(() => import("./pages/hotels"));
const HotelPage = page(() => import("./pages/hotel"));
const HotelDay = page(() => import("./pages/hotel-day"));
const HotelPayoutPage = page(() => import("./pages/hotel-payout"));
const HotelReports = page(() => import("./pages/hotel-reports"));
const Renewals = page(() => import("./pages/renewals"));
const RenewLease = page(() => import("./pages/renew-lease"));
const RenewalPage = page(() => import("./pages/renewal"));
const Checks = page(() => import("./pages/checks"));
const Account = page(() => import("./pages/account"));
const TeamHome = page(() => import("./pages/team"));
const TeamMemberPage = page(() => import("./pages/team-member"));
const TeamPortfolios = page(() => import("./pages/team-portfolios"));
const TeamProperties = page(() => import("./pages/team-properties"));
const TeamActivity = page(() => import("./pages/team-oversight").then((file) => ({ default: file.TeamActivity })));
const TeamWorkload = page(() => import("./pages/team-oversight").then((file) => ({ default: file.TeamWorkload })));
const ForgotPassword = page(() => import("./pages/reset-password").then((file) => ({ default: file.ForgotPassword })));
const ResetPassword = page(() => import("./pages/reset-password").then((file) => ({ default: file.ResetPassword })));
const GiveUnit = page(() => import("./pages/give-unit"));
const TenantPage = page(() => import("./pages/tenant"));
const RepairPage = page(() => import("./pages/repair"));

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
      <ProtectedRoute path="/landlord/reports" component={Reports} allowedRoles={["landlord"]} />
      <ProtectedRoute path="/landlord/messages" component={PropertyManagerMessages} allowedRoles={["landlord"]} />
      <ProtectedRoute path="/landlord/settings" component={Account} allowedRoles={["landlord"]} />
      <ProtectedRoute path="/manager" component={ManagerDashboard} allowedRoles={["property_manager"]} />
      <ProtectedRoute path="/manager/messages" component={PropertyManagerMessages} allowedRoles={["property_manager"]} />
      <ProtectedRoute path="/maintenance-staff" component={MaintenanceStaffDashboard} allowedRoles={["maintenance_staff"]} />
      <ProtectedRoute path="/notifications" component={Notifications} />
      <ProtectedRoute path="/reports" component={Reports} allowedRoles={["property_manager"]} />
      <ProtectedRoute path="/tenants" component={Tenants} allowedRoles={["property_manager", "landlord"]} />
      <ProtectedRoute path="/tenants/:id" component={TenantPage} allowedRoles={["property_manager", "landlord"]} />
      <ProtectedRoute path="/tenants/:id/unit" component={GiveUnit} allowedRoles={["property_manager"]} />
      <ProtectedRoute path="/maintenance/:id" component={RepairPage} allowedRoles={["property_manager", "landlord"]} />
      <ProtectedRoute path="/work-orders" component={WorkOrders} allowedRoles={["maintenance_staff"]} />
      <ProtectedRoute path="/map" component={Map} allowedRoles={["maintenance_staff"]} />
      <ProtectedRoute path="/history" component={HistoryPage} allowedRoles={["maintenance_staff"]} />
      <ProtectedRoute path="/add-unit" component={AddUnit} allowedRoles={["property_manager", "landlord"]} />
      <ProtectedRoute path="/add-tenant" component={AddTenant} allowedRoles={["property_manager", "landlord"]} />
      <ProtectedRoute path="/applicants" component={Applicants} allowedRoles={["property_manager", "landlord"]} />
      <ProtectedRoute path="/applicants/:id" component={ApplicantPage} allowedRoles={["property_manager", "landlord"]} />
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
      <Route path="/apply" component={Apply} />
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
          <AppShell><PageBoundary><Router /></PageBoundary></AppShell>
        </TooltipProvider>
      </AuthProvider>
    </QueryClientProvider>
  );
}

export default App;
