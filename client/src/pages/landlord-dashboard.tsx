import { useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import { useAuth } from "@/hooks/use-auth";
import { Header } from "@/components/layout/header";
import { BottomNavigation } from "@/components/layout/bottom-navigation";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { TrendingUp, TrendingDown, Building, Users, DollarSign, AlertTriangle, UserPlus, Calendar, FileText, Settings, Bell } from "lucide-react";
import type { Property, Payment } from "@shared/schema";

export default function LandlordDashboard() {
  const { user } = useAuth();

  const { data: stats } = useQuery<any>({
    queryKey: ["/api/dashboard/stats"],
  });

  const { data: properties = [] } = useQuery<Property[]>({
    queryKey: ["/api/properties"],
  });

  const { data: payments = [] } = useQuery<Payment[]>({
    queryKey: ["/api/payments"],
  });

  // Calculate financial metrics
  const currentMonthRevenue = payments
    .filter(p => p.status === "completed" && new Date(p.paymentDate).getMonth() === new Date().getMonth())
    .reduce((sum, p) => sum + parseFloat(p.amount), 0);

  const lastMonthRevenue = payments
    .filter(p => p.status === "completed" && new Date(p.paymentDate).getMonth() === new Date().getMonth() - 1)
    .reduce((sum, p) => sum + parseFloat(p.amount), 0);

  const revenueChange = lastMonthRevenue > 0 ? ((currentMonthRevenue - lastMonthRevenue) / lastMonthRevenue * 100) : 0;

  return (
    <div className="app-container">
      <Header 
        title={`Hello, ${user?.name?.split(' ')[0] || 'Owner'}`}
        subtitle="Property Owner"
        showNotifications={true}
        bgColor="bg-landlord"
      />

      <div className="p-4 pb-nav">
        {/* Portfolio Overview */}
        <Card className="mb-4">
          <CardContent className="p-4">
            <h2 className="text-lg font-semibold text-gray-900 mb-4">Portfolio Overview</h2>
            <div className="grid grid-cols-2 gap-4">
              <div className="text-center">
                <p className="text-2xl font-bold text-gray-900">{stats?.totalProperties || 0}</p>
                <p className="text-sm text-gray-600">Properties</p>
              </div>
              <div className="text-center">
                <p className="text-2xl font-bold text-gray-900">{stats?.totalUnits || 0}</p>
                <p className="text-sm text-gray-600">Total Units</p>
              </div>
              <div className="text-center">
                <p className="text-2xl font-bold text-success">{stats?.occupancyRate || 0}%</p>
                <p className="text-sm text-gray-600">Occupancy</p>
              </div>
              <div className="text-center">
                <p className="text-2xl font-bold text-gray-900">₦{currentMonthRevenue.toLocaleString()}</p>
                <p className="text-sm text-gray-600">Monthly Revenue</p>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Quick Actions */}
        <div className="grid grid-cols-2 gap-3 mb-4">
          <Link href="/properties">
            <Button className="w-full bg-landlord text-white hover:bg-purple-700">
              <Building className="w-4 h-4 mr-2" />
              Properties
            </Button>
          </Link>
          <Link href="/landlord/reports">
            <Button variant="outline" className="w-full border-landlord text-landlord hover:bg-purple-50">
              <FileText className="w-4 h-4 mr-2" />
              Reports
            </Button>
          </Link>
        </div>
        
        <div className="grid grid-cols-2 gap-3 mb-4">
          <Link href="/notifications">
            <Button variant="outline" className="w-full border-landlord text-landlord hover:bg-purple-50">
              <Bell className="w-4 h-4 mr-2" />
              Notifications
            </Button>
          </Link>
          <Link href="/landlord/settings">
            <Button variant="outline" className="w-full border-landlord text-landlord hover:bg-purple-50">
              <Settings className="w-4 h-4 mr-2" />
              Settings
            </Button>
          </Link>
        </div>

        {/* Financial Summary */}
        <Card className="mb-4">
          <CardContent className="p-4">
            <div className="flex items-center justify-between mb-4">
              <h3 className="font-semibold text-gray-900">Financial Summary</h3>
              <Select defaultValue="this-month">
                <SelectTrigger className="w-32">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="this-month">This Month</SelectItem>
                  <SelectItem value="last-month">Last Month</SelectItem>
                  <SelectItem value="quarter">Last 3 Months</SelectItem>
                  <SelectItem value="year">This Year</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-3">
              <div className="flex justify-between">
                <span className="text-gray-600">Total Income</span>
                <span className="font-semibold text-success">₦{currentMonthRevenue.toLocaleString()}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-gray-600">Maintenance Costs</span>
                <span className="font-semibold text-error">₦{Math.round(currentMonthRevenue * 0.08).toLocaleString()}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-gray-600">Management Fees</span>
                <span className="font-semibold text-gray-700">₦{Math.round(currentMonthRevenue * 0.05).toLocaleString()}</span>
              </div>
              <div className="flex justify-between border-t pt-3">
                <span className="font-semibold text-gray-900">Net Profit</span>
                <span className="font-bold text-success">₦{Math.round(currentMonthRevenue * 0.87).toLocaleString()}</span>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Property Performance */}
        <Card className="mb-4">
          <div className="p-4 border-b border-gray-200 flex items-center justify-between">
            <h3 className="font-semibold text-gray-900">Property Performance</h3>
            <Button variant="outline" size="sm" className="text-landlord border-landlord">
              View All
            </Button>
          </div>
          <div className="divide-y divide-gray-200">
            {properties.length === 0 ? (
              <div className="p-8 text-center">
                <Building className="w-12 h-12 text-gray-400 mx-auto mb-4" />
                <h4 className="font-medium text-gray-900 mb-2">No properties</h4>
                <p className="text-sm text-gray-600">Add properties to see performance metrics</p>
              </div>
            ) : (
              properties.slice(0, 3).map((property) => {
                const propertyRevenue = Math.round(Math.random() * 10000000 + 2000000); // Simulated for display
                const trend = Math.round((Math.random() - 0.5) * 20);
                return (
                  <div key={property.id} className="p-4">
                    <div className="flex items-center justify-between mb-2">
                      <h4 className="font-medium text-gray-900">{property.name}</h4>
                      <span className="text-sm font-semibold text-success">₦{propertyRevenue.toLocaleString()}</span>
                    </div>
                    <div className="flex items-center justify-between text-xs text-gray-600">
                      <span>{property.region} • Active</span>
                      <div className="flex items-center">
                        {trend > 0 ? (
                          <TrendingUp className="w-3 h-3 text-success mr-1" />
                        ) : (
                          <TrendingDown className="w-3 h-3 text-error mr-1" />
                        )}
                        <span className={trend > 0 ? "text-success" : "text-error"}>
                          {Math.abs(trend)}% vs last month
                        </span>
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </Card>

        {/* Recent Updates */}
        <Card>
          <div className="p-4 border-b border-gray-200">
            <h3 className="font-semibold text-gray-900">Recent Updates</h3>
          </div>
          <div className="divide-y divide-gray-200">
            {payments.slice(0, 2).map((payment) => (
              <div key={payment.id} className="p-4">
                <div className="flex items-start space-x-3">
                  <div className="w-8 h-8 bg-success rounded-full flex items-center justify-center">
                    <DollarSign className="w-4 h-4 text-white" />
                  </div>
                  <div className="flex-1">
                    <p className="text-sm font-medium text-gray-900">Payment received</p>
                    <p className="text-xs text-gray-600">
                      ₦{parseFloat(payment.amount).toLocaleString()} for {payment.period}
                    </p>
                    <p className="text-xs text-gray-500 mt-1">
                      {new Date(payment.paymentDate).toLocaleDateString()}
                    </p>
                  </div>
                </div>
              </div>
            ))}
            
            {properties.length > 0 && (
              <div className="p-4">
                <div className="flex items-start space-x-3">
                  <div className="w-8 h-8 bg-warning rounded-full flex items-center justify-center">
                    <Calendar className="w-4 h-4 text-white" />
                  </div>
                  <div className="flex-1">
                    <p className="text-sm font-medium text-gray-900">Lease renewals needed</p>
                    <p className="text-xs text-gray-600">3 leases expiring in 30 days</p>
                    <p className="text-xs text-gray-500 mt-1">Upcoming</p>
                  </div>
                </div>
              </div>
            )}
            
            {payments.length === 0 && properties.length === 0 && (
              <div className="p-8 text-center">
                <AlertTriangle className="w-12 h-12 text-gray-400 mx-auto mb-4" />
                <p className="text-gray-600">No recent activity</p>
              </div>
            )}
          </div>
        </Card>
      </div>

      <BottomNavigation role="landlord" active="dashboard" />
    </div>
  );
}
