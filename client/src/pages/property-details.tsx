import { useParams, Link } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/hooks/use-auth";
import { Header } from "@/components/layout/header";
import { BottomNavigation } from "@/components/layout/bottom-navigation";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { MapPin, Edit, Plus, Users, Home, Wrench, Hotel, KeyRound } from "lucide-react";
import type { Property, Unit } from "@shared/schema";

export default function PropertyDetails() {
  const { id } = useParams();
  const { user } = useAuth();

  const { data: property, isLoading: propertyLoading } = useQuery<Property>({
    queryKey: ["/api/properties", id],
  });

  const { data: units = [], isLoading: unitsLoading } = useQuery<Unit[]>({
    queryKey: ["/api/properties", id, "units"],
  });

  if (propertyLoading || unitsLoading) {
    return (
      <div className="app-container">
        <Header title="Property Details" showBack={true} />
        <div className="p-4 pb-nav">
          <div className="animate-pulse space-y-4">
            <div className="h-40 bg-gray-200 rounded-lg"></div>
            <div className="h-4 bg-gray-200 rounded"></div>
            <div className="h-3 bg-gray-200 rounded"></div>
            <div className="grid grid-cols-2 gap-3">
              <div className="h-20 bg-gray-200 rounded-lg"></div>
              <div className="h-20 bg-gray-200 rounded-lg"></div>
            </div>
          </div>
        </div>
        <BottomNavigation role={user?.role || "property_manager"} active="properties" />
      </div>
    );
  }

  if (!property) {
    return (
      <div className="app-container">
        <Header title="Property Details" showBack={true} />
        <div className="p-4 pb-nav">
          <div className="text-center py-8">
            <h3 className="text-lg font-semibold text-gray-900 mb-2">Property not found</h3>
            <p className="text-gray-600">The property you're looking for doesn't exist.</p>
          </div>
        </div>
        <BottomNavigation role={user?.role || "property_manager"} active="properties" />
      </div>
    );
  }

  const occupiedUnits = units.filter(unit => unit.status === "occupied").length;
  const vacantUnits = units.filter(unit => unit.status === "vacant").length;
  const maintenanceUnits = units.filter(unit => unit.status === "reserved").length;
  const occupancyRate = units.length > 0 ? Math.round((occupiedUnits / units.length) * 100) : 0;

  const getStatusBadge = (status: string) => {
    switch (status) {
      case "active":
        return <Badge className="status-active">Active</Badge>;
      case "inactive":
        return <Badge className="status-inactive">Inactive</Badge>;
      case "under_maintenance":
        return <Badge className="status-under-maintenance">Under Maintenance</Badge>;
      default:
        return <Badge variant="secondary">{status}</Badge>;
    }
  };

  const propertyTypeLabel = {
    tenancy_house: "Tenancy House",
    shortlet_apartment: "Shortlet Apartment",
    hotel: "Hotel",
  }[property.propertyType] || "Unclassified";

  const PropertyTypeIcon = property.propertyType === "hotel"
    ? Hotel
    : property.propertyType === "shortlet_apartment"
      ? KeyRound
      : Home;

  const getUnitStatusBadge = (status: string) => {
    switch (status) {
      case "occupied":
        return <Badge className="status-occupied">Occupied</Badge>;
      case "vacant":
        return <Badge className="status-vacant">Vacant</Badge>;
      case "reserved":
        return <Badge className="status-maintenance">Maintenance</Badge>;
      default:
        return <Badge variant="secondary">{status}</Badge>;
    }
  };

  return (
    <div className="app-container">
      <Header 
        title="Property Details" 
        showBack={true}
        action={
          user?.role === "property_manager" ? (
            <Button variant="ghost" size="sm">
              <Edit className="w-4 h-4" />
            </Button>
          ) : undefined
        }
      />

      <div className="p-4 pb-nav">
        {/* Property Header */}
        <Card className="mb-4">
          <CardContent className="p-4">
            <img 
              src="https://images.unsplash.com/photo-1486406146926-c627a92ad1ab?ixlib=rb-4.0.3&auto=format&fit=crop&w=800&h=300"
              alt={property.name}
              className="w-full h-40 object-cover rounded-lg mb-4"
            />
            
            <h2 className="text-xl font-bold text-gray-900 mb-2">{property.name}</h2>
            <p className="text-gray-600 mb-3">{property.address}</p>
            
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                {getStatusBadge(property.status)}
                <Badge variant="outline" className="border-blue-200 text-blue-700">
                  <PropertyTypeIcon className="mr-1 h-3 w-3" />
                  {propertyTypeLabel}
                </Badge>
              </div>
              <Button variant="outline" size="sm" className="text-manager">
                <MapPin className="w-4 h-4 mr-1" />
                View on Map
              </Button>
            </div>
          </CardContent>
        </Card>

        {/* Quick Stats */}
        <div className="grid grid-cols-2 gap-3 mb-4">
          <Card>
            <CardContent className="p-4 text-center">
              <p className="text-2xl font-bold text-gray-900">{units.length}</p>
              <p className="text-sm text-gray-600">Total Units</p>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="p-4 text-center">
              <p className="text-2xl font-bold text-success">{occupancyRate}%</p>
              <p className="text-sm text-gray-600">Occupancy</p>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="p-4 text-center">
              <p className="text-2xl font-bold text-gray-900">₦{(occupiedUnits * 450000).toLocaleString()}</p>
              <p className="text-sm text-gray-600">Monthly Revenue</p>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="p-4 text-center">
              <p className="text-2xl font-bold text-warning">{maintenanceUnits}</p>
              <p className="text-sm text-gray-600">Pending Issues</p>
            </CardContent>
          </Card>
        </div>

        {/* Units List */}
        <Card>
          <div className="p-4 border-b border-gray-200 flex items-center justify-between">
            <h3 className="font-semibold text-gray-900">Units</h3>
            {user?.role === "property_manager" && (
              <Link href="/add-unit">
                <Button size="sm" variant="outline" className="text-manager border-manager" data-testid="button-add-unit">
                  <Plus className="w-4 h-4 mr-1" />
                  Add Unit
                </Button>
              </Link>
            )}
          </div>
          <div className="divide-y divide-gray-200">
            {units.length === 0 ? (
              <div className="p-8 text-center">
                <Home className="w-12 h-12 text-gray-400 mx-auto mb-4" />
                <h4 className="font-medium text-gray-900 mb-2">No units added</h4>
                <p className="text-sm text-gray-600">Start by adding units to this property</p>
              </div>
            ) : (
              units.map((unit) => (
                <div key={unit.id} className="p-4 flex items-center justify-between">
                  <div className="flex items-center">
                    <div className="w-10 h-10 bg-gray-100 rounded-lg flex items-center justify-center mr-3">
                      <span className="font-semibold text-gray-700">{unit.unitNumber}</span>
                    </div>
                    <div>
                      <p className="font-medium text-gray-900">Unit {unit.unitNumber}</p>
                      <p className="text-sm text-gray-600">₦{parseFloat(unit.rentAmount).toLocaleString()}/month</p>
                    </div>
                  </div>
                  <div className="text-right">
                    {getUnitStatusBadge(unit.status)}
                    {unit.currentTenantId && (
                      <p className="text-xs text-gray-500 mt-1">Tenant ID: {unit.currentTenantId.slice(-8)}</p>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </Card>

        {/* Activity Summary */}
        <Card className="mt-4">
          <div className="p-4 border-b border-gray-200">
            <h3 className="font-semibold text-gray-900">Recent Activity</h3>
          </div>
          <div className="p-4">
            <div className="space-y-3">
              <div className="flex items-start space-x-3">
                <div className="w-8 h-8 bg-warning rounded-full flex items-center justify-center">
                  <Wrench className="w-4 h-4 text-white" />
                </div>
                <div className="flex-1">
                  <p className="text-sm font-medium text-gray-900">Maintenance requests pending</p>
                  <p className="text-xs text-gray-600">{maintenanceUnits} units require attention</p>
                  <p className="text-xs text-gray-500 mt-1">Today</p>
                </div>
              </div>
              
              <div className="flex items-start space-x-3">
                <div className="w-8 h-8 bg-success rounded-full flex items-center justify-center">
                  <Users className="w-4 h-4 text-white" />
                </div>
                <div className="flex-1">
                  <p className="text-sm font-medium text-gray-900">High occupancy rate</p>
                  <p className="text-xs text-gray-600">{occupancyRate}% of units are occupied</p>
                  <p className="text-xs text-gray-500 mt-1">Current status</p>
                </div>
              </div>
            </div>
          </div>
        </Card>
      </div>

      <BottomNavigation role={user?.role || "property_manager"} active="properties" />
    </div>
  );
}
