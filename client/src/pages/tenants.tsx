import { frequencyLabel, type RentFrequency } from "@shared/rent";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import { useAccess, useAuth } from "@/hooks/use-auth";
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
  const { can } = useAccess();
  const [searchTerm, setSearchTerm] = useState("");

  // Fetch real tenants data from API
  const { data: tenants = [], isLoading } = useQuery<any[]>({
    queryKey: ["/api/tenants"],
  });

  // No sample data needed - using real API data

  // Transform API data to match component structure and filter
  const transformedTenants = tenants.map(tenant => ({
    id: tenant.id,
    name: tenant.name,
    email: tenant.email,
    phone: tenant.phone,
    role: tenant.role,
    profilePhotoUrl: tenant.profilePhotoUrl,
    createdAt: new Date(tenant.createdAt),
    lastLogin: tenant.lastLogin ? new Date(tenant.lastLogin) : null,
    unit: tenant.unitId ? {
      id: tenant.unitId,
      unitNumber: tenant.unitNumber,
      floor: tenant.floor,
      type: tenant.type,
      status: tenant.status,
      rentAmount: tenant.rentAmount,
      rentFrequency: (tenant.rentFrequency ?? "monthly") as RentFrequency,
      leaseStart: tenant.leaseStart ? new Date(tenant.leaseStart) : null,
      leaseEnd: tenant.leaseEnd ? new Date(tenant.leaseEnd) : null,
      property: {
        id: tenant.propertyId,
        name: tenant.propertyName,
        address: tenant.propertyAddress,
        region: tenant.propertyRegion,
      }
    } : undefined
  }));

  const filteredTenants = transformedTenants.filter((tenant) => {
    const searchLower = searchTerm.toLowerCase();
    return (
      tenant.name.toLowerCase().includes(searchLower) ||
      tenant.email.toLowerCase().includes(searchLower) ||
      (tenant.unit?.unitNumber?.toLowerCase().includes(searchLower)) ||
      (tenant.unit?.property?.name?.toLowerCase().includes(searchLower))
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

  const getLeaseStatus = (leaseEnd?: Date, hasLease = false) => {
    if (!leaseEnd) return { status: hasLease ? "Open-ended" : "No Lease", className: "bg-gray-500" };
    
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
          user?.role === "property_manager" && can("leases") ? (
            <Link href="/add-tenant">
              <Button size="sm" className="bg-manager text-white" data-testid="button-add-tenant">
                <Plus className="w-4 h-4 mr-1" />
                Add
              </Button>
            </Link>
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
              <p className="text-lg font-bold text-gray-900">{transformedTenants.length}</p>
              <p className="text-xs text-gray-600">Total</p>
            </CardContent>
          </Card>
          
          <Card>
            <CardContent className="p-3 text-center">
              <div className="w-5 h-5 bg-green-600 rounded-full mx-auto mb-1"></div>
              <p className="text-lg font-bold text-gray-900">
                {transformedTenants.filter(t => getLeaseStatus(t.unit?.leaseEnd || undefined).status === "Active").length}
              </p>
              <p className="text-xs text-gray-600">Active</p>
            </CardContent>
          </Card>
          
          <Card>
            <CardContent className="p-3 text-center">
              <div className="w-5 h-5 bg-warning rounded-full mx-auto mb-1"></div>
              <p className="text-lg font-bold text-gray-900">
                {transformedTenants.filter(t => getLeaseStatus(t.unit?.leaseEnd || undefined).status === "Expiring Soon").length}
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
              const leaseStatus = getLeaseStatus(tenant.unit?.leaseEnd || undefined, !!tenant.unit?.leaseStart);
              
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
                          <div className="min-w-0">
                            <h3 className="font-semibold text-gray-900 truncate">
                              {tenant.name}
                            </h3>
                            {tenant.unit && (
                              <div className="flex items-center text-sm text-gray-600 mb-1">
                                <MapPin className="w-3 h-3 mr-1 shrink-0" />
                                <span className="truncate">
                                  {tenant.unit?.property?.name} - Unit {tenant.unit?.unitNumber}
                                </span>
                              </div>
                            )}
                          </div>
                          <Badge className={`${leaseStatus.className} ml-2 shrink-0 text-white text-xs`}>
                            {leaseStatus.status}
                          </Badge>
                        </div>
                        
                        <div className="space-y-1">
                          <div className="flex items-center text-sm text-gray-600">
                            <Mail className="w-3 h-3 mr-2" />
                            <span className="truncate">{tenant.email}</span>
                          </div>
                          {tenant.phone && <div className="flex items-center text-sm text-gray-600">
                            <Phone className="w-3 h-3 mr-2" />
                            <span>{tenant.phone}</span>
                          </div>}
                        </div>
                        
                        <div className="flex flex-wrap justify-between items-center gap-2 mt-3 pt-3 border-t border-gray-100">
                          <span className="text-sm font-medium text-gray-900">
                            {tenant.unit?.rentAmount ? `₦${parseFloat(tenant.unit.rentAmount).toLocaleString()}/${frequencyLabel[tenant.unit.rentFrequency]}` : "No unit assigned"}
                          </span>
                          <div className="flex space-x-2">
                            {tenant.phone && (
                              <Button asChild variant="outline" size="sm"><a href={`tel:${tenant.phone.replace(/[^+\d]/g, "")}`}>Call</a></Button>
                            )}
                            <Button asChild variant="outline" size="sm"><a href={`mailto:${tenant.email}`}>Email</a></Button>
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