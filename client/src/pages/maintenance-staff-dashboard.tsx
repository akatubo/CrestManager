import { useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import { useAuth } from "@/hooks/use-auth";
import { Header } from "@/components/layout/header";
import { BottomNavigation } from "@/components/layout/bottom-navigation";
import { MaintenanceCard } from "@/components/maintenance/maintenance-card";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { MapPin, Navigation, Clock, CheckCircle, AlertTriangle, Phone, MessageCircle, Camera, FileText } from "lucide-react";
import type { MaintenanceRequest } from "@shared/schema";

export default function MaintenanceStaffDashboard() {
  const { user } = useAuth();

  const { data: stats } = useQuery({
    queryKey: ["/api/dashboard/stats"],
  });

  const { data: workOrders = [] } = useQuery<MaintenanceRequest[]>({
    queryKey: ["/api/maintenance"],
  });

  const todayOrders = workOrders.filter(order => {
    const today = new Date().toDateString();
    return new Date(order.createdAt).toDateString() === today;
  });

  const inProgressOrders = workOrders.filter(order => order.status === "in_progress");
  const urgentOrders = workOrders.filter(order => order.priority === "high" && order.status === "open");

  return (
    <div className="app-container">
      <Header 
        title={`Hello, ${user?.name?.split(' ')[0] || 'Staff'}`}
        subtitle="Maintenance Staff"
        showNotifications={true}
        bgColor="bg-maintenance"
      />

      <div className="p-4 pb-nav">
        {/* Today's Summary */}
        <div className="grid grid-cols-2 gap-3 mb-4">
          <Card>
            <CardContent className="p-4 text-center">
              <p className="text-2xl font-bold text-gray-900">{todayOrders.length}</p>
              <p className="text-sm text-gray-600">Assigned Today</p>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="p-4 text-center">
              <p className="text-2xl font-bold text-success">{workOrders.filter(o => o.status === "closed").length}</p>
              <p className="text-sm text-gray-600">Completed</p>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="p-4 text-center">
              <p className="text-2xl font-bold text-info">{inProgressOrders.length}</p>
              <p className="text-sm text-gray-600">In Progress</p>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="p-4 text-center">
              <p className="text-2xl font-bold text-error">{urgentOrders.length}</p>
              <p className="text-sm text-gray-600">Urgent</p>
            </CardContent>
          </Card>
        </div>

        {/* Current Route */}
        <Card className="mb-4">
          <CardContent className="p-4">
            <div className="flex items-center justify-between mb-3">
              <h3 className="font-semibold text-gray-900">Today's Route</h3>
              <Link href="/map">
                <Button size="sm" variant="outline" className="text-maintenance border-maintenance">
                  <MapPin className="w-4 h-4 mr-1" />
                  View Map
                </Button>
              </Link>
            </div>
            
            <div className="bg-gray-100 rounded-lg h-32 flex items-center justify-center mb-3">
              <div className="text-center">
                <MapPin className="w-8 h-8 text-gray-400 mx-auto mb-2" />
                <p className="text-sm text-gray-600">Route optimization enabled</p>
                <p className="text-xs text-gray-500">{workOrders.length} locations • Est. {Math.max(workOrders.length * 1.2, 2).toFixed(1)} hours</p>
              </div>
            </div>
            
            <Link href="/work-orders">
              <Button className="w-full bg-maintenance text-white hover:bg-orange-600">
                <Navigation className="w-4 h-4 mr-2" />
                Open Work Orders
              </Button>
            </Link>
          </CardContent>
        </Card>

        {/* Work Orders */}
        <Card>
          <div className="p-4 border-b border-gray-200 flex items-center justify-between">
            <h3 className="font-semibold text-gray-900">Work Orders</h3>
            <div className="flex space-x-2">
              <Badge className="bg-error text-white text-xs">
                Urgent ({urgentOrders.length})
              </Badge>
              <Badge variant="secondary" className="text-xs">
                All ({workOrders.length})
              </Badge>
            </div>
          </div>
          <div className="divide-y divide-gray-200">
            {workOrders.length === 0 ? (
              <div className="p-8 text-center">
                <CheckCircle className="w-12 h-12 text-gray-400 mx-auto mb-4" />
                <h4 className="font-medium text-gray-900 mb-2">No work orders</h4>
                <p className="text-sm text-gray-600">All caught up! Check back later for new assignments.</p>
              </div>
            ) : (
              workOrders.slice(0, 5).map((order) => (
                <div key={order.id} className="p-4">
                  <MaintenanceCard request={order} />
                </div>
              ))
            )}
          </div>
        </Card>
      </div>

      <BottomNavigation role="maintenance_staff" active="dashboard" />
    </div>
  );
}
