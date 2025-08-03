import { useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import { useAuth } from "@/hooks/use-auth";
import { Header } from "@/components/layout/header";
import { BottomNavigation } from "@/components/layout/bottom-navigation";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { CreditCard, Wrench, MessageCircle, FileText, CheckCircle, Clock } from "lucide-react";

export default function TenantDashboard() {
  const { user } = useAuth();

  const { data: stats } = useQuery<any>({
    queryKey: ["/api/dashboard/stats"],
  });

  const { data: payments = [] } = useQuery<any[]>({
    queryKey: ["/api/payments"],
  });

  const { data: maintenanceRequests = [] } = useQuery<any[]>({
    queryKey: ["/api/maintenance"],
  });

  const currentDate = new Date();
  const nextMonth = new Date(currentDate.getFullYear(), currentDate.getMonth() + 1, 1);
  const nextRentDue = nextMonth.toLocaleDateString('en-US', { 
    year: 'numeric', 
    month: 'short', 
    day: 'numeric' 
  });

  const lastPayment = payments.length > 0 ? payments[0] : null;
  const monthlyRent = stats?.unit?.rentAmount ? parseFloat(stats.unit.rentAmount) : 450000;

  return (
    <div className="app-container">
      <Header 
        title={`Hello, ${user?.name?.split(' ')[0] || 'Tenant'}`}
        subtitle={`${stats?.unit?.unitNumber ? `Unit ${stats.unit.unitNumber}` : 'Tenant'}`}
        showNotifications={true}
        bgColor="bg-tenant"
      />

      <div className="p-4 pb-nav">
        {/* Rent Status Card */}
        <Card className="mb-4">
          <CardContent className="p-4">
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-lg font-semibold text-gray-900">Rent Status</h2>
              <Badge className={lastPayment?.status === "completed" ? "status-closed" : "bg-warning text-white"}>
                {lastPayment?.status === "completed" ? "Paid" : "Due Soon"}
              </Badge>
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div>
                <p className="text-sm text-gray-600">Monthly Rent</p>
                <p className="text-xl font-bold text-gray-900">₦{monthlyRent.toLocaleString()}</p>
              </div>
              <div>
                <p className="text-sm text-gray-600">Next Due Date</p>
                <p className="text-xl font-bold text-gray-900">{nextRentDue}</p>
              </div>
            </div>
            <Link href="/pay-rent">
              <Button className="w-full mt-4 bg-tenant text-white hover:bg-green-700">
                Pay Rent
              </Button>
            </Link>
          </CardContent>
        </Card>

        {/* Quick Actions */}
        <div className="grid grid-cols-2 gap-3 mb-4">
          <Link href="/submit-maintenance">
            <Card className="hover:shadow-md transition-shadow cursor-pointer">
              <CardContent className="p-4 text-center">
                <Wrench className="w-8 h-8 text-warning mx-auto mb-2" />
                <p className="text-sm font-medium text-gray-900">Submit Request</p>
                <p className="text-xs text-gray-600">Maintenance</p>
              </CardContent>
            </Card>
          </Link>

          <Link href="/tenant/messages">
            <Card className="hover:shadow-md transition-shadow cursor-pointer">
              <CardContent className="p-4 text-center">
                <MessageCircle className="w-8 h-8 text-manager mx-auto mb-2" />
                <p className="text-sm font-medium text-gray-900">Messages</p>
                <p className="text-xs text-gray-600">Contact Manager</p>
              </CardContent>
            </Card>
          </Link>

          <Link href="/tenant/payments">
            <Card className="hover:shadow-md transition-shadow cursor-pointer">
              <CardContent className="p-4 text-center">
                <FileText className="w-8 h-8 text-info mx-auto mb-2" />
                <p className="text-sm font-medium text-gray-900">Payment History</p>
                <p className="text-xs text-gray-600">View Receipts</p>
              </CardContent>
            </Card>
          </Link>

          <Link href="/tenant/lease">
            <Card className="hover:shadow-md transition-shadow cursor-pointer">
              <CardContent className="p-4 text-center">
                <FileText className="w-8 h-8 text-landlord mx-auto mb-2" />
                <p className="text-sm font-medium text-gray-900">Lease Details</p>
                <p className="text-xs text-gray-600">View Agreement</p>
              </CardContent>
            </Card>
          </Link>
        </div>

        {/* Recent Activity */}
        <Card className="mb-4">
          <div className="p-4 border-b border-gray-200">
            <h3 className="font-semibold text-gray-900">Recent Activity</h3>
          </div>
          <div className="divide-y divide-gray-200">
            {lastPayment && (
              <div className="p-4">
                <div className="flex items-start space-x-3">
                  <div className="w-8 h-8 bg-success rounded-full flex items-center justify-center">
                    <CheckCircle className="w-4 h-4 text-white" />
                  </div>
                  <div className="flex-1">
                    <p className="text-sm font-medium text-gray-900">Rent payment processed</p>
                    <p className="text-xs text-gray-600">
                      ₦{parseFloat(lastPayment.amount).toLocaleString()} for {lastPayment.period}
                    </p>
                    <p className="text-xs text-gray-500 mt-1">
                      {new Date(lastPayment.paymentDate).toLocaleDateString()}
                    </p>
                  </div>
                </div>
              </div>
            )}
            
            {maintenanceRequests.slice(0, 2).map((request) => (
              <div key={request.id} className="p-4">
                <div className="flex items-start space-x-3">
                  <div className="w-8 h-8 bg-info rounded-full flex items-center justify-center">
                    <Wrench className="w-4 h-4 text-white" />
                  </div>
                  <div className="flex-1">
                    <p className="text-sm font-medium text-gray-900">Maintenance request updated</p>
                    <p className="text-xs text-gray-600">{request.title} - {request.status.replace("_", " ")}</p>
                    <p className="text-xs text-gray-500 mt-1">
                      {new Date(request.createdAt).toLocaleDateString()}
                    </p>
                  </div>
                </div>
              </div>
            ))}
            
            {!lastPayment && maintenanceRequests.length === 0 && (
              <div className="p-8 text-center">
                <Clock className="w-12 h-12 text-gray-400 mx-auto mb-4" />
                <p className="text-gray-600">No recent activity</p>
              </div>
            )}
          </div>
        </Card>

        {/* Property Information */}
        {stats?.unit && (
          <Card>
            <div className="p-4 border-b border-gray-200">
              <h3 className="font-semibold text-gray-900">Your Unit</h3>
            </div>
            <div className="p-4">
              <img 
                src="https://images.unsplash.com/photo-1586023492125-27b2c045efd7?ixlib=rb-4.0.3&auto=format&fit=crop&w=800&h=300"
                alt="Unit interior"
                className="w-full h-32 object-cover rounded-lg mb-4"
              />
              
              <h4 className="font-semibold text-gray-900 mb-2">Unit {stats.unit.unitNumber}</h4>
              <p className="text-sm text-gray-600 mb-2">Property address will be shown here</p>
              
              <div className="grid grid-cols-2 gap-4 text-sm">
                <div>
                  <p className="text-gray-600">Lease Start</p>
                  <p className="font-medium text-gray-900">
                    {stats.unit.leaseStart ? new Date(stats.unit.leaseStart).toLocaleDateString() : "N/A"}
                  </p>
                </div>
                <div>
                  <p className="text-gray-600">Lease End</p>
                  <p className="font-medium text-gray-900">
                    {stats.unit.leaseEnd ? new Date(stats.unit.leaseEnd).toLocaleDateString() : "N/A"}
                  </p>
                </div>
              </div>
            </div>
          </Card>
        )}
      </div>

      <BottomNavigation role="tenant" active="home" />
    </div>
  );
}
