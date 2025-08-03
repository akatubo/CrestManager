import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/hooks/use-auth";
import { Header } from "@/components/layout/header";
import { BottomNavigation } from "@/components/layout/bottom-navigation";
import { Card, CardContent } from "@/components/ui/card";
import { FileText, Calendar, MapPin, DollarSign } from "lucide-react";

export default function TenantLease() {
  const { user } = useAuth();

  const { data: stats } = useQuery<any>({
    queryKey: ["/api/dashboard/stats"],
  });

  const unit = stats?.unit;

  return (
    <div className="app-container">
      <Header 
        title="Lease Details"
        showBack={true}
        bgColor="bg-tenant"
      />

      <div className="p-4 pb-nav">
        {unit ? (
          <>
            {/* Unit Information */}
            <Card className="mb-4">
              <CardContent className="p-4">
                <h2 className="text-lg font-semibold text-gray-900 mb-4">Unit Information</h2>
                <div className="space-y-3">
                  <div className="flex items-center space-x-3">
                    <MapPin className="w-5 h-5 text-gray-400" />
                    <div>
                      <p className="font-medium text-gray-900">Unit {unit.unitNumber}</p>
                      <p className="text-sm text-gray-600">Sunset Towers, Lekki Phase 1</p>
                    </div>
                  </div>
                  <div className="flex items-center space-x-3">
                    <DollarSign className="w-5 h-5 text-gray-400" />
                    <div>
                      <p className="font-medium text-gray-900">₦{parseFloat(unit.rentAmount || '0').toLocaleString()}/month</p>
                      <p className="text-sm text-gray-600">Monthly Rent</p>
                    </div>
                  </div>
                </div>
              </CardContent>
            </Card>

            {/* Lease Terms */}
            <Card className="mb-4">
              <CardContent className="p-4">
                <h2 className="text-lg font-semibold text-gray-900 mb-4">Lease Terms</h2>
                <div className="grid grid-cols-2 gap-4">
                  <div className="flex items-center space-x-2">
                    <Calendar className="w-4 h-4 text-gray-400" />
                    <div>
                      <p className="text-sm text-gray-600">Start Date</p>
                      <p className="font-medium text-gray-900">
                        {unit.leaseStart ? new Date(unit.leaseStart).toLocaleDateString() : "Not set"}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center space-x-2">
                    <Calendar className="w-4 h-4 text-gray-400" />
                    <div>
                      <p className="text-sm text-gray-600">End Date</p>
                      <p className="font-medium text-gray-900">
                        {unit.leaseEnd ? new Date(unit.leaseEnd).toLocaleDateString() : "Not set"}
                      </p>
                    </div>
                  </div>
                </div>
              </CardContent>
            </Card>

            {/* Property Features */}
            <Card className="mb-4">
              <CardContent className="p-4">
                <h2 className="text-lg font-semibold text-gray-900 mb-4">Property Features</h2>
                <div className="grid grid-cols-2 gap-4 text-sm">
                  <div>
                    <p className="text-gray-600">Type</p>
                    <p className="font-medium text-gray-900 capitalize">{unit.type || 'Apartment'}</p>
                  </div>
                  <div>
                    <p className="text-gray-600">Floor</p>
                    <p className="font-medium text-gray-900">{unit.floor || 'N/A'}</p>
                  </div>
                  <div>
                    <p className="text-gray-600">Status</p>
                    <p className="font-medium text-gray-900 capitalize">{unit.status}</p>
                  </div>
                  <div>
                    <p className="text-gray-600">Unit ID</p>
                    <p className="font-medium text-gray-900 font-mono text-xs">{unit.id}</p>
                  </div>
                </div>
              </CardContent>
            </Card>

            {/* Lease Agreement */}
            <Card>
              <CardContent className="p-4">
                <h2 className="text-lg font-semibold text-gray-900 mb-4">Lease Agreement</h2>
                <div className="text-center py-8">
                  <FileText className="w-12 h-12 text-gray-400 mx-auto mb-4" />
                  <p className="text-gray-600 mb-2">Digital lease agreement</p>
                  <p className="text-sm text-gray-500">Contact property management for the full lease document</p>
                </div>
              </CardContent>
            </Card>
          </>
        ) : (
          <Card>
            <CardContent className="p-8 text-center">
              <FileText className="w-12 h-12 text-gray-400 mx-auto mb-4" />
              <p className="text-gray-600">No lease information available</p>
              <p className="text-sm text-gray-500 mt-2">Please contact property management</p>
            </CardContent>
          </Card>
        )}
      </div>

      <BottomNavigation role="tenant" active="profile" />
    </div>
  );
}