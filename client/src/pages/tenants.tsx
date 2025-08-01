import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import { useAuth } from "@/hooks/use-auth";
import { Header } from "@/components/layout/header";
import { BottomNavigation } from "@/components/layout/bottom-navigation";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Search, Users, Phone, Mail, MapPin, Plus } from "lucide-react";
import type { User, Unit, Property } from "@shared/schema";

interface TenantWithUnit extends User {
  unit?: Unit & { property?: Property };
}

export default function Tenants() {
  const { user } = useAuth();
  const [searchTerm, setSearchTerm] = useState("");

  // For now, we'll show a placeholder as the tenants API endpoint doesn't exist yet
  const { data: tenants = [], isLoading } = useQuery<TenantWithUnit[]>({
    queryKey: ["/api/tenants"],
    enabled: false, // Disable until we implement the endpoint
  });

  // Sample data for demonstration
  const sampleTenants: TenantWithUnit[] = [
    {
      id: "1",
      name: "John Doe",
      email: "john.doe@email.com",
      phone: "+234 803 123 4567",
      role: "tenant" as const,
      password: "",
      profilePhotoUrl: null,
      createdAt: new Date(),
      lastLogin: null,
      unit: {
        id: "unit1",
        propertyId: "prop1",
        unitNumber: "A-101",
        floor: "1st Floor",
        type: "apartment" as const,
        status: "occupied" as const,
        currentTenantId: "1",
        rentAmount: "450000",
        leaseStart: new Date(),
        leaseEnd: new Date(Date.now() + 365 * 24 * 60 * 60 * 1000),
        property: {
          id: "prop1",
          name: "Sunrise Apartments",
          address: "123 Victoria Island Road",
          region: "Victoria Island",
          location: null,
          ownerId: "owner1",
          managerId: user?.id || "",
          status: "active" as const,
          createdAt: new Date(),
        }
      }
    },
    {
      id: "2",
      name: "Jane Smith",
      email: "jane.smith@email.com",
      phone: "+234 803 765 4321",
      role: "tenant" as const,
      password: "",
      profilePhotoUrl: null,
      createdAt: new Date(),
      lastLogin: null,
      unit: {
        id: "unit2",
        propertyId: "prop1",
        unitNumber: "B-205",
        floor: "2nd Floor",
        type: "apartment" as const,
        status: "occupied" as const,
        currentTenantId: "2",
        rentAmount: "520000",
        leaseStart: new Date(),
        leaseEnd: new Date(Date.now() + 300 * 24 * 60 * 60 * 1000),
        property: {
          id: "prop1",
          name: "Sunrise Apartments",
          address: "123 Victoria Island Road",
          region: "Victoria Island",
          location: null,
          ownerId: "owner1",
          managerId: user?.id || "",
          status: "active" as const,
          createdAt: new Date(),
        }
      }
    }
  ];

  const filteredTenants = sampleTenants.filter((tenant) => {
    const searchLower = searchTerm.toLowerCase();
    return (
      tenant.name.toLowerCase().includes(searchLower) ||
      tenant.email.toLowerCase().includes(searchLower) ||
      (tenant.unit?.unitNumber?.toLowerCase().includes(searchLower)) ||
      (tenant.unit?.property?.name.toLowerCase().includes(searchLower))
    );
  });

  const getInitials = (name: string) => {
    return name
      .split(' ')
      .map(n => n[0])
      .join('')
      .toUpperCase()
      .slice(0, 2);
  };

  const getLeaseStatus = (leaseEnd?: Date) => {
    if (!leaseEnd) return { status: "No Lease", className: "bg-gray-500" };
    
    const daysUntilExpiry = Math.ceil((leaseEnd.getTime() - Date.now()) / (1000 * 60 * 60 * 24));
    
    if (daysUntilExpiry < 0) {
      return { status: "Expired", className: "bg-red-600" };
    } else if (daysUntilExpiry <= 30) {
      return { status: "Expiring Soon", className: "bg-warning" };
    } else {
      return { status: "Active", className: "bg-green-600" };
    }
  };

  if (isLoading) {
    return (
      <div className="app-container">
        <Header title="Tenants" />
        <div className="p-4 pb-nav">
          <div className="space-y-4">
            {[...Array(3)].map((_, i) => (
              <div key={i} className="bg-white rounded-lg p-4 shadow-sm border animate-pulse">
                <div className="flex items-center space-x-3">
                  <div className="w-12 h-12 bg-gray-200 rounded-full"></div>
                  <div className="flex-1">
                    <div className="h-4 bg-gray-200 rounded mb-2"></div>
                    <div className="h-3 bg-gray-200 rounded"></div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
        <BottomNavigation role={user?.role || "property_manager"} active="tenants" />
      </div>
    );
  }

  return (
    <div className="app-container">
      <Header 
        title="Tenants" 
        showBack={true}
        action={
          user?.role === "property_manager" ? (
            <Button size="sm" className="bg-manager text-white">
              <Plus className="w-4 h-4 mr-1" />
              Add
            </Button>
          ) : undefined
        }
      />
      
      <div className="p-4 pb-nav">
        {/* Search */}
        <div className="relative mb-6">
          <Input
            placeholder="Search tenants..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="pl-10"
          />
          <Search className="w-4 h-4 absolute left-3 top-1/2 transform -translate-y-1/2 text-gray-400" />
        </div>

        {/* Summary Cards */}
        <div className="grid grid-cols-3 gap-3 mb-6">
          <Card>
            <CardContent className="p-3 text-center">
              <Users className="w-5 h-5 text-manager mx-auto mb-1" />
              <p className="text-lg font-bold text-gray-900">{sampleTenants.length}</p>
              <p className="text-xs text-gray-600">Total</p>
            </CardContent>
          </Card>
          
          <Card>
            <CardContent className="p-3 text-center">
              <div className="w-5 h-5 bg-green-600 rounded-full mx-auto mb-1"></div>
              <p className="text-lg font-bold text-gray-900">
                {sampleTenants.filter(t => getLeaseStatus(t.unit?.leaseEnd || undefined).status === "Active").length}
              </p>
              <p className="text-xs text-gray-600">Active</p>
            </CardContent>
          </Card>
          
          <Card>
            <CardContent className="p-3 text-center">
              <div className="w-5 h-5 bg-warning rounded-full mx-auto mb-1"></div>
              <p className="text-lg font-bold text-gray-900">
                {sampleTenants.filter(t => getLeaseStatus(t.unit?.leaseEnd || undefined).status === "Expiring Soon").length}
              </p>
              <p className="text-xs text-gray-600">Expiring</p>
            </CardContent>
          </Card>
        </div>

        {/* Tenants List */}
        <div className="space-y-3">
          {filteredTenants.length === 0 ? (
            <div className="text-center py-8">
              <div className="text-gray-400 mb-4">
                <Users className="w-12 h-12 mx-auto" />
              </div>
              <h3 className="text-lg font-semibold text-gray-900 mb-2">No tenants found</h3>
              <p className="text-gray-600 mb-4">
                {searchTerm 
                  ? "Try adjusting your search" 
                  : "No tenants have been added yet"
                }
              </p>
            </div>
          ) : (
            filteredTenants.map((tenant) => {
              const leaseStatus = getLeaseStatus(tenant.unit?.leaseEnd || undefined);
              
              return (
                <Card key={tenant.id} className="hover:shadow-md transition-shadow">
                  <CardContent className="p-4">
                    <div className="flex items-start space-x-3">
                      <Avatar className="w-12 h-12">
                        <AvatarImage src={tenant.profilePhotoUrl || undefined} />
                        <AvatarFallback className="bg-manager text-white">
                          {getInitials(tenant.name)}
                        </AvatarFallback>
                      </Avatar>
                      
                      <div className="flex-1 min-w-0">
                        <div className="flex items-start justify-between mb-2">
                          <div>
                            <h3 className="font-semibold text-gray-900 truncate">
                              {tenant.name}
                            </h3>
                            <div className="flex items-center text-sm text-gray-600 mb-1">
                              <MapPin className="w-3 h-3 mr-1" />
                              <span className="truncate">
                                {tenant.unit?.property?.name} - Unit {tenant.unit?.unitNumber}
                              </span>
                            </div>
                          </div>
                          <Badge className={`${leaseStatus.className} text-white text-xs`}>
                            {leaseStatus.status}
                          </Badge>
                        </div>
                        
                        <div className="space-y-1">
                          <div className="flex items-center text-sm text-gray-600">
                            <Mail className="w-3 h-3 mr-2" />
                            <span className="truncate">{tenant.email}</span>
                          </div>
                          <div className="flex items-center text-sm text-gray-600">
                            <Phone className="w-3 h-3 mr-2" />
                            <span>{tenant.phone}</span>
                          </div>
                        </div>
                        
                        <div className="flex justify-between items-center mt-3 pt-3 border-t border-gray-100">
                          <span className="text-sm font-medium text-gray-900">
                            ₦{parseFloat(tenant.unit?.rentAmount || "0").toLocaleString()}/month
                          </span>
                          <div className="flex space-x-2">
                            <Button variant="outline" size="sm">
                              Contact
                            </Button>
                            <Button variant="outline" size="sm">
                              View
                            </Button>
                          </div>
                        </div>
                      </div>
                    </div>
                  </CardContent>
                </Card>
              );
            })
          )}
        </div>
      </div>

      <BottomNavigation role={user?.role || "property_manager"} active="tenants" />
    </div>
  );
}