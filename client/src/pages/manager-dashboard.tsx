import { useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import { useAuth } from "@/hooks/use-auth";
import { Header } from "@/components/layout/header";
import { BottomNavigation } from "@/components/layout/bottom-navigation";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { 
  Building2, 
  Users, 
  Wrench, 
  DollarSign, 
  AlertTriangle, 
  Plus,
  TrendingUp,
  Calendar,
  MapPin
} from "lucide-react";
import type { Property, MaintenanceRequest, Payment } from "@shared/schema";

export default function ManagerDashboard() {
  const { user } = useAuth();

  const { data: stats } = useQuery<any>({
    queryKey: ["/api/dashboard/stats"],
  });

  const { data: properties = [] } = useQuery<Property[]>({
    queryKey: ["/api/properties"],
  });

  const { data: maintenanceRequests = [] } = useQuery<MaintenanceRequest[]>({
    queryKey: ["/api/maintenance"],
  });

  const { data: payments = [] } = useQuery<Payment[]>({
    queryKey: ["/api/payments"],
  });

  const urgentRequests = maintenanceRequests.filter(req => 
    req.priority === "high" && req.status === "open"
  );

  const pendingRequests = maintenanceRequests.filter(req => req.status === "open");

  return (
    <div className="app-container">
      <Header 
        title={`Hello, ${user?.name?.split(' ')[0] || 'Manager'}`}
        subtitle="Property Manager"
        showNotifications={true}
        bgColor="bg-manager"
        action={
          <Link href="/properties">
            <Button variant="ghost" size="sm" className="text-white hover:bg-white/20">
              <Plus className="w-4 h-4 mr-1" />
              Add
            </Button>
          </Link>
        }
      />

      <div className="p-4 pb-nav">
        {/* Overview Cards */}
        <div className="grid grid-cols-2 gap-3 mb-4">
          <Card>
            <CardContent className="p-4 text-center">
              <Building2 className="w-6 h-6 text-manager mx-auto mb-2" />
              <p className="text-2xl font-bold text-gray-900">{stats?.totalProperties || 0}</p>
              <p className="text-sm text-gray-600">Properties</p>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="p-4 text-center">
              <Users className="w-6 h-6 text-manager mx-auto mb-2" />
              <p className="text-2xl font-bold text-gray-900">{stats?.occupiedUnits || 0}</p>
              <p className="text-sm text-gray-600">Occupied Units</p>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="p-4 text-center">
              <Wrench className="w-6 h-6 text-warning mx-auto mb-2" />
              <p className="text-2xl font-bold text-gray-900">{stats?.pendingRequests || 0}</p>
              <p className="text-sm text-gray-600">Pending Requests</p>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="p-4 text-center">
              <AlertTriangle className="w-6 h-6 text-destructive mx-auto mb-2" />
              <p className="text-2xl font-bold text-gray-900">{urgentRequests.length}</p>
              <p className="text-sm text-gray-600">Urgent</p>
            </CardContent>
          </Card>
        </div>

        {/* Quick Actions */}
        <Card className="mb-4">
          <CardContent className="p-4">
            <h3 className="font-semibold text-gray-900 mb-3">Quick Actions</h3>
            <div className="grid grid-cols-2 gap-3">
              <Link href="/properties">
                <Button className="w-full bg-manager text-white hover:bg-blue-700">
                  <Building2 className="w-4 h-4 mr-2" />
                  Manage Properties
                </Button>
              </Link>
              <Link href="/maintenance">
                <Button variant="outline" className="w-full">
                  <Wrench className="w-4 h-4 mr-2" />
                  View Requests
                </Button>
              </Link>
            </div>
          </CardContent>
        </Card>

        {/* Recent Properties */}
        <Card className="mb-4">
          <CardContent className="p-4">
            <div className="flex items-center justify-between mb-3">
              <h3 className="font-semibold text-gray-900">Recent Properties</h3>
              <Link href="/properties">
                <Button variant="ghost" size="sm" className="text-manager">
                  View All
                </Button>
              </Link>
            </div>
            
            {properties.length === 0 ? (
              <div className="text-center py-8">
                <Building2 className="w-12 h-12 text-gray-300 mx-auto mb-3" />
                <p className="text-sm text-gray-500 mb-3">No properties yet</p>
                <Link href="/properties">
                  <Button className="bg-manager text-white">
                    <Plus className="w-4 h-4 mr-1" />
                    Add Property
                  </Button>
                </Link>
              </div>
            ) : (
              <div className="space-y-3">
                {properties.slice(0, 3).map((property) => (
                  <Link key={property.id} href={`/properties/${property.id}`}>
                    <div className="flex items-center justify-between p-3 rounded-lg border hover:bg-gray-50">
                      <div className="flex items-center">
                        <div className="w-10 h-10 bg-manager/10 rounded-lg flex items-center justify-center mr-3">
                          <Building2 className="w-5 h-5 text-manager" />
                        </div>
                        <div>
                          <p className="font-medium text-gray-900">{property.name}</p>
                          <p className="text-sm text-gray-500 flex items-center">
                            <MapPin className="w-3 h-3 mr-1" />
                            {property.address}
                          </p>
                        </div>
                      </div>
                      <Badge variant="secondary">Active</Badge>
                    </div>
                  </Link>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        {/* Urgent Maintenance */}
        {urgentRequests.length > 0 && (
          <Card className="mb-4">
            <CardContent className="p-4">
              <div className="flex items-center justify-between mb-3">
                <div className="flex items-center">
                  <AlertTriangle className="w-5 h-5 text-destructive mr-2" />
                  <h3 className="font-semibold text-gray-900">Urgent Maintenance</h3>
                </div>
                <Link href="/maintenance">
                  <Button variant="ghost" size="sm" className="text-destructive">
                    View All
                  </Button>
                </Link>
              </div>
              
              <div className="space-y-2">
                {urgentRequests.slice(0, 2).map((request) => (
                  <div key={request.id} className="flex items-center justify-between p-3 rounded-lg bg-red-50 border border-red-100">
                    <div>
                      <p className="font-medium text-gray-900">{request.title}</p>
                      <p className="text-sm text-gray-600">{request.description.slice(0, 50)}...</p>
                    </div>
                    <Badge className="bg-destructive text-white">Urgent</Badge>
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>
        )}
      </div>

      <BottomNavigation role="property_manager" active="home" />
    </div>
  );
}