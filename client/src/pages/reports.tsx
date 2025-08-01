import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/hooks/use-auth";
import { Header } from "@/components/layout/header";
import { BottomNavigation } from "@/components/layout/bottom-navigation";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { 
  TrendingUp, 
  TrendingDown, 
  DollarSign, 
  Calendar, 
  Download,
  FileText,
  BarChart3,
  PieChart,
  Building,
  Users,
  Wrench
} from "lucide-react";
import type { Property, Payment, MaintenanceRequest } from "@shared/schema";

export default function Reports() {
  const { user } = useAuth();

  const { data: properties = [] } = useQuery<Property[]>({
    queryKey: ["/api/properties"],
  });

  const { data: payments = [] } = useQuery<Payment[]>({
    queryKey: ["/api/payments"],
  });

  const { data: maintenanceRequests = [] } = useQuery<MaintenanceRequest[]>({
    queryKey: ["/api/maintenance"],
  });

  // Calculate metrics
  const totalProperties = properties.length;
  const activeProperties = properties.filter(p => p.status === "active").length;
  
  const totalPayments = payments.reduce((sum, payment) => 
    sum + parseFloat(payment.amount.toString()), 0
  );
  
  const completedPayments = payments.filter(p => p.status === "completed").length;
  const pendingPayments = payments.filter(p => p.status === "pending").length;
  
  const openMaintenance = maintenanceRequests.filter(r => r.status === "open").length;
  const completedMaintenance = maintenanceRequests.filter(r => r.status === "closed").length;

  // Monthly trends (simplified)
  const thisMonth = new Date().getMonth();
  const thisMonthPayments = payments.filter(p => {
    const paymentDate = new Date(p.paymentDate);
    return paymentDate.getMonth() === thisMonth;
  });

  const thisMonthRevenue = thisMonthPayments.reduce((sum, payment) => 
    sum + parseFloat(payment.amount.toString()), 0
  );

  return (
    <div className="app-container">
      <Header 
        title="Reports & Analytics" 
        showBack={true}
      />
      
      <div className="p-4 pb-nav">
        {/* Key Metrics */}
        <div className="grid grid-cols-2 gap-3 mb-6">
          <Card>
            <CardContent className="p-4 text-center">
              <Building className="w-6 h-6 text-manager mx-auto mb-2" />
              <p className="text-2xl font-bold text-gray-900">{totalProperties}</p>
              <p className="text-sm text-gray-600">Total Properties</p>
            </CardContent>
          </Card>
          
          <Card>
            <CardContent className="p-4 text-center">
              <DollarSign className="w-6 h-6 text-green-600 mx-auto mb-2" />
              <p className="text-2xl font-bold text-gray-900">₦{totalPayments.toLocaleString()}</p>
              <p className="text-sm text-gray-600">Total Revenue</p>
            </CardContent>
          </Card>
          
          <Card>
            <CardContent className="p-4 text-center">
              <Wrench className="w-6 h-6 text-warning mx-auto mb-2" />
              <p className="text-2xl font-bold text-gray-900">{openMaintenance}</p>
              <p className="text-sm text-gray-600">Open Requests</p>
            </CardContent>
          </Card>
          
          <Card>
            <CardContent className="p-4 text-center">
              <BarChart3 className="w-6 h-6 text-manager mx-auto mb-2" />
              <p className="text-2xl font-bold text-gray-900">{activeProperties}</p>
              <p className="text-sm text-gray-600">Active Properties</p>
            </CardContent>
          </Card>
        </div>

        {/* Monthly Performance */}
        <Card className="mb-4">
          <CardHeader>
            <CardTitle className="flex items-center text-gray-900">
              <TrendingUp className="w-5 h-5 mr-2 text-green-600" />
              This Month's Performance
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="space-y-4">
              <div className="flex justify-between items-center">
                <span className="text-gray-600">Revenue</span>
                <div className="flex items-center">
                  <span className="text-lg font-semibold text-gray-900">
                    ₦{thisMonthRevenue.toLocaleString()}
                  </span>
                  <TrendingUp className="w-4 h-4 text-green-600 ml-2" />
                </div>
              </div>
              
              <div className="flex justify-between items-center">
                <span className="text-gray-600">Completed Payments</span>
                <Badge className="bg-green-600 text-white">
                  {completedPayments} of {payments.length}
                </Badge>
              </div>
              
              <div className="flex justify-between items-center">
                <span className="text-gray-600">Maintenance Completion</span>
                <Badge className="bg-manager text-white">
                  {completedMaintenance} completed
                </Badge>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Payment Status */}
        <Card className="mb-4">
          <CardHeader>
            <CardTitle className="flex items-center text-gray-900">
              <DollarSign className="w-5 h-5 mr-2 text-green-600" />
              Payment Status
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="space-y-3">
              <div className="flex justify-between items-center">
                <span className="text-gray-600">Completed Payments</span>
                <Badge className="bg-green-600 text-white">{completedPayments}</Badge>
              </div>
              <div className="flex justify-between items-center">
                <span className="text-gray-600">Pending Payments</span>
                <Badge className="bg-warning text-white">{pendingPayments}</Badge>
              </div>
              <div className="flex justify-between items-center">
                <span className="text-gray-600">Success Rate</span>
                <span className="text-lg font-semibold text-gray-900">
                  {payments.length > 0 ? Math.round((completedPayments / payments.length) * 100) : 0}%
                </span>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Available Reports */}
        <Card className="mb-4">
          <CardHeader>
            <CardTitle className="flex items-center text-gray-900">
              <FileText className="w-5 h-5 mr-2 text-manager" />
              Available Reports
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="space-y-3">
              <div className="flex items-center justify-between p-3 rounded-lg border">
                <div className="flex items-center">
                  <PieChart className="w-5 h-5 text-manager mr-3" />
                  <div>
                    <p className="font-medium text-gray-900">Financial Summary</p>
                    <p className="text-sm text-gray-500">Revenue and payment analysis</p>
                  </div>
                </div>
                <Button variant="outline" size="sm">
                  <Download className="w-4 h-4 mr-1" />
                  Export
                </Button>
              </div>

              <div className="flex items-center justify-between p-3 rounded-lg border">
                <div className="flex items-center">
                  <BarChart3 className="w-5 h-5 text-manager mr-3" />
                  <div>
                    <p className="font-medium text-gray-900">Property Performance</p>
                    <p className="text-sm text-gray-500">Occupancy and maintenance metrics</p>
                  </div>
                </div>
                <Button variant="outline" size="sm">
                  <Download className="w-4 h-4 mr-1" />
                  Export
                </Button>
              </div>

              <div className="flex items-center justify-between p-3 rounded-lg border">
                <div className="flex items-center">
                  <Calendar className="w-5 h-5 text-manager mr-3" />
                  <div>
                    <p className="font-medium text-gray-900">Monthly Report</p>
                    <p className="text-sm text-gray-500">Complete monthly breakdown</p>
                  </div>
                </div>
                <Button variant="outline" size="sm">
                  <Download className="w-4 h-4 mr-1" />
                  Export
                </Button>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>

      <BottomNavigation role={user?.role || "property_manager"} active="reports" />
    </div>
  );
}