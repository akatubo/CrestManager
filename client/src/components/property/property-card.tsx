import { Badge } from "@/components/ui/badge";
import { ChevronRight } from "lucide-react";
import type { Property } from "@shared/schema";

interface PropertyCardProps {
  property: Property;
}

export function PropertyCard({ property }: PropertyCardProps) {
  // Mock data for units - in a real app this would come from API
  const totalUnits = Math.floor(Math.random() * 40) + 10;
  const occupiedUnits = Math.floor(totalUnits * (0.7 + Math.random() * 0.3));
  const vacantUnits = totalUnits - occupiedUnits;
  const maintenanceUnits = Math.floor(Math.random() * 3);

  const getStatusBadge = (status: string) => {
    switch (status) {
      case "active":
        return <Badge className="status-active">Active</Badge>;
      case "inactive":
        return <Badge className="status-inactive">Inactive</Badge>;
      case "under_maintenance":
        return <Badge className="status-under-maintenance">Maintenance</Badge>;
      default:
        return <Badge variant="secondary">{status}</Badge>;
    }
  };

  return (
    <div className="bg-white rounded-lg p-4 shadow-sm border hover:shadow-md transition-shadow cursor-pointer">
      <div className="flex items-start justify-between mb-3">
        <div className="flex-1">
          <h3 className="font-semibold text-gray-900">{property.name}</h3>
          <p className="text-sm text-gray-600">{property.address}</p>
          <div className="flex items-center mt-1 space-x-2">
            {getStatusBadge(property.status)}
            <span className="text-xs text-gray-500">{totalUnits} Units</span>
          </div>
        </div>
        <ChevronRight className="w-5 h-5 text-gray-400" />
      </div>
      
      <div className="grid grid-cols-3 gap-4 text-center">
        <div>
          <p className="text-lg font-semibold text-gray-900">{occupiedUnits}</p>
          <p className="text-xs text-gray-600">Occupied</p>
        </div>
        <div>
          <p className="text-lg font-semibold text-gray-900">{vacantUnits}</p>
          <p className="text-xs text-gray-600">Vacant</p>
        </div>
        <div>
          <p className="text-lg font-semibold text-gray-900">{maintenanceUnits}</p>
          <p className="text-xs text-gray-600">Maintenance</p>
        </div>
      </div>
    </div>
  );
}
