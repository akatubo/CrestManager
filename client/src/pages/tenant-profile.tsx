import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/hooks/use-auth";
import { Header } from "@/components/layout/header";
import { BottomNavigation } from "@/components/layout/bottom-navigation";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { User, MapPin, Phone, Mail, Calendar, Home } from "lucide-react";
import { Link } from "wouter";

export default function TenantProfile() {
  const { user } = useAuth();

  const { data: stats } = useQuery<any>({
    queryKey: ["/api/dashboard/stats"],
  });

  const unit = stats?.unit;

  return (
    <div className="app-container">
      <Header 
        title="Profile"
        showBack={true}
        bgColor="bg-tenant"
      />

      <div className="p-4 pb-nav">
        {/* Profile Header */}
        <Card className="mb-4">
          <CardContent className="p-4 text-center">
            <div className="w-16 h-16 bg-tenant rounded-full flex items-center justify-center mx-auto mb-4">
              <User className="w-8 h-8 text-white" />
            </div>
            <h2 className="text-xl font-semibold text-gray-900">{user?.name}</h2>
            <p className="text-gray-600">{user?.email}</p>
            <Badge className="mt-2 bg-tenant text-white">Tenant</Badge>
          </CardContent>
        </Card>

        {/* Contact Information */}
        <Card className="mb-4">
          <div className="p-4 border-b border-gray-200">
            <h3 className="font-semibold text-gray-900">Contact Information</h3>
          </div>
          <CardContent className="p-4 space-y-3">
            <div className="flex items-center space-x-3">
              <Mail className="w-5 h-5 text-gray-400" />
              <span className="text-gray-900">{user?.email}</span>
            </div>
            <div className="flex items-center space-x-3">
              <Phone className="w-5 h-5 text-gray-400" />
              <span className="text-gray-900">{user?.phone || 'Not provided'}</span>
            </div>
          </CardContent>
        </Card>

        {/* Unit Information */}
        {unit && (
          <Card className="mb-4">
            <div className="p-4 border-b border-gray-200">
              <h3 className="font-semibold text-gray-900">Current Unit</h3>
            </div>
            <CardContent className="p-4 space-y-3">
              <div className="flex items-center space-x-3">
                <Home className="w-5 h-5 text-gray-400" />
                <div>
                  <p className="font-medium text-gray-900">Unit {unit.unitNumber}</p>
                  {stats?.property?.name && <p className="text-sm text-gray-600">{stats.property.name}</p>}
                </div>
              </div>
              {stats?.property?.address && <div className="flex items-center space-x-3">
                <MapPin className="w-5 h-5 shrink-0 text-gray-400" />
                <span className="text-gray-900">{stats.property.address}</span>
              </div>}
              <div className="flex items-center space-x-3">
                <Calendar className="w-5 h-5 text-gray-400" />
                <div>
                  <p className="text-sm text-gray-600">Lease Period</p>
                  <p className="text-gray-900">
                    {unit.leaseStart ? new Date(unit.leaseStart).toLocaleDateString() : "N/A"} - 
                    {unit.leaseEnd ? new Date(unit.leaseEnd).toLocaleDateString() : "N/A"}
                  </p>
                </div>
              </div>
            </CardContent>
          </Card>
        )}

        {/* Quick Actions */}
        <Card className="mb-4">
          <div className="p-4 border-b border-gray-200">
            <h3 className="font-semibold text-gray-900">Quick Actions</h3>
          </div>
          <CardContent className="p-4 space-y-3">
            <Link href="/tenant/payments">
              <Button variant="outline" className="w-full justify-start">
                Payment History
              </Button>
            </Link>
            <Link href="/tenant/lease">
              <Button variant="outline" className="w-full justify-start">
                View Lease Agreement
              </Button>
            </Link>
            <Link href="/tenant/messages">
              <Button variant="outline" className="w-full justify-start">
                Contact Property Manager
              </Button>
            </Link>
          </CardContent>
        </Card>

        {/* Account Actions */}
        <Card>
          <CardContent className="p-4">
            <p className="text-center text-gray-600">
              Contact property management for account changes
            </p>
          </CardContent>
        </Card>
      </div>

      <BottomNavigation role="tenant" active="profile" />
    </div>
  );
}