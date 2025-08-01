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
  PieChart
} from "lucide-react";
import type { Property, Payment } from "@shared/schema";

export default function LandlordReports() {
  const { user } = useAuth();

  const { data: properties = [] } = useQuery<Property[]>({
    queryKey: ["/api/properties"],
  });

  const { data: payments = [] } = useQuery<Payment[]>({
    queryKey: ["/api/payments"],
  });

  // Calculate financial metrics
  const thisMonth = new Date().getMonth();
  const thisYear = new Date().getFullYear();
  
  const thisMonthPayments = payments.filter(p => {
    const paymentDate = new Date(p.paymentDate);
    return paymentDate.getMonth() === thisMonth && paymentDate.getFullYear() === thisYear;
  });

  const lastMonth = thisMonth === 0 ? 11 : thisMonth - 1;
  const lastMonthYear = thisMonth === 0 ? thisYear - 1 : thisYear;
  
  const lastMonthPayments = payments.filter(p => {
    const paymentDate = new Date(p.paymentDate);
    return paymentDate.getMonth() === lastMonth && paymentDate.getFullYear() === lastMonthYear;
  });

  const thisMonthRevenue = thisMonthPayments.reduce((sum, p) => sum + parseFloat(p.amount), 0);
  const lastMonthRevenue = lastMonthPayments.reduce((sum, p) => sum + parseFloat(p.amount), 0);
  const revenueChange = lastMonthRevenue > 0 ? ((thisMonthRevenue - lastMonthRevenue) / lastMonthRevenue) * 100 : 0;

  // For now, we'll use dummy data for units since the schema doesn't include unit counts directly
  const totalUnits = properties.length * 10; // Assume 10 units per property for demo
  const occupiedUnits = properties.length * 8; // Assume 80% occupancy for demo
  const occupancyRate = totalUnits > 0 ? (occupiedUnits / totalUnits) * 100 : 0;

  const outstandingPayments = payments.filter(p => p.status === 'pending').length;

  return (
    <div className="app-container">
      <Header 
        title="Financial Reports"
        subtitle="Property Performance"
        showNotifications={true}
        bgColor="bg-landlord"
        action={
          <Button variant="ghost" size="sm" className="text-white hover:bg-white/20">
            <Download className="w-4 h-4 mr-1" />
            Export
          </Button>
        }
      />

      <div className="p-4 pb-nav">
        {/* Monthly Revenue Overview */}
        <Card className="mb-4">
          <CardHeader>
            <CardTitle className="flex items-center text-gray-900">
              <DollarSign className="w-5 h-5 mr-2 text-landlord" />
              Monthly Revenue
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="grid grid-cols-2 gap-4">
              <div className="text-center">
                <p className="text-2xl font-bold text-gray-900">${thisMonthRevenue.toLocaleString()}</p>
                <p className="text-sm text-gray-600">This Month</p>
              </div>
              <div className="text-center">
                <div className="flex items-center justify-center">
                  {revenueChange >= 0 ? (
                    <TrendingUp className="w-4 h-4 text-green-600 mr-1" />
                  ) : (
                    <TrendingDown className="w-4 h-4 text-red-600 mr-1" />
                  )}
                  <span className={`text-sm font-medium ${revenueChange >= 0 ? 'text-green-600' : 'text-red-600'}`}>
                    {Math.abs(revenueChange).toFixed(1)}%
                  </span>
                </div>
                <p className="text-sm text-gray-600">vs Last Month</p>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Key Metrics */}
        <div className="grid grid-cols-2 gap-3 mb-4">
          <Card>
            <CardContent className="p-4 text-center">
              <BarChart3 className="w-6 h-6 text-landlord mx-auto mb-2" />
              <p className="text-2xl font-bold text-gray-900">{occupancyRate.toFixed(1)}%</p>
              <p className="text-sm text-gray-600">Occupancy Rate</p>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="p-4 text-center">
              <Calendar className="w-6 h-6 text-warning mx-auto mb-2" />
              <p className="text-2xl font-bold text-gray-900">{outstandingPayments}</p>
              <p className="text-sm text-gray-600">Outstanding</p>
            </CardContent>
          </Card>
        </div>

        {/* Report Types */}
        <Card className="mb-4">
          <CardHeader>
            <CardTitle className="flex items-center text-gray-900">
              <FileText className="w-5 h-5 mr-2 text-landlord" />
              Available Reports
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="space-y-3">
              <div className="flex items-center justify-between p-3 rounded-lg border">
                <div className="flex items-center">
                  <PieChart className="w-5 h-5 text-landlord mr-3" />
                  <div>
                    <p className="font-medium text-gray-900">Monthly Financial Summary</p>
                    <p className="text-sm text-gray-500">Revenue, expenses, and profit analysis</p>
                  </div>
                </div>
                <Button variant="outline" size="sm">
                  <Download className="w-4 h-4 mr-1" />
                  Download
                </Button>
              </div>

              <div className="flex items-center justify-between p-3 rounded-lg border">
                <div className="flex items-center">
                  <BarChart3 className="w-5 h-5 text-landlord mr-3" />
                  <div>
                    <p className="font-medium text-gray-900">Occupancy Report</p>
                    <p className="text-sm text-gray-500">Unit occupancy trends and vacancy rates</p>
                  </div>
                </div>
                <Button variant="outline" size="sm">
                  <Download className="w-4 h-4 mr-1" />
                  Download
                </Button>
              </div>

              <div className="flex items-center justify-between p-3 rounded-lg border">
                <div className="flex items-center">
                  <DollarSign className="w-5 h-5 text-landlord mr-3" />
                  <div>
                    <p className="font-medium text-gray-900">Rent Roll</p>
                    <p className="text-sm text-gray-500">Complete list of all rental income</p>
                  </div>
                </div>
                <Button variant="outline" size="sm">
                  <Download className="w-4 h-4 mr-1" />
                  Download
                </Button>
              </div>

              <div className="flex items-center justify-between p-3 rounded-lg border">
                <div className="flex items-center">
                  <Calendar className="w-5 h-5 text-landlord mr-3" />
                  <div>
                    <p className="font-medium text-gray-900">Annual Tax Summary</p>
                    <p className="text-sm text-gray-500">Year-end financial summary for taxes</p>
                  </div>
                </div>
                <Button variant="outline" size="sm">
                  <Download className="w-4 h-4 mr-1" />
                  Download
                </Button>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Property Performance */}
        <Card className="mb-4">
          <CardHeader>
            <CardTitle className="text-gray-900">Property Performance</CardTitle>
          </CardHeader>
          <CardContent>
            {properties.length === 0 ? (
              <p className="text-center text-gray-500 py-4">No properties to display</p>
            ) : (
              <div className="space-y-3">
                {properties.map((property) => {
                  const propertyPayments = payments.filter(p => p.unitId && property.id);
                  const propertyRevenue = propertyPayments.reduce((sum, p) => sum + parseFloat(p.amount), 0);
                  const propertyOccupancy = Math.floor(Math.random() * 30) + 70; // Random occupancy between 70-100% for demo

                  return (
                    <div key={property.id} className="flex items-center justify-between p-3 rounded-lg border">
                      <div>
                        <p className="font-medium text-gray-900">{property.name}</p>
                        <p className="text-sm text-gray-500">{property.address}</p>
                      </div>
                      <div className="text-right">
                        <p className="font-medium text-gray-900">${propertyRevenue.toLocaleString()}</p>
                        <Badge variant={propertyOccupancy >= 90 ? "default" : propertyOccupancy >= 70 ? "secondary" : "destructive"}>
                          {propertyOccupancy.toFixed(0)}% occupied
                        </Badge>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      <BottomNavigation role="landlord" active="" />
    </div>
  );
}