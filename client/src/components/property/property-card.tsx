import { Badge } from "@/components/ui/badge";
import { ChevronRight, Hotel, Home, KeyRound } from "lucide-react";
import type { Property } from "@shared/schema";

interface PropertyCardProps {
  property: Property;
}

export function PropertyCard({ property }: PropertyCardProps) {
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

  const getPropertyType = (type: string) => {
    switch (type) {
      case "shortlet_apartment":
        return { label: "Shortlet Apartment", icon: KeyRound, className: "bg-violet-50 text-violet-700" };
      case "hotel":
        return { label: "Hotel", icon: Hotel, className: "bg-amber-50 text-amber-700" };
      default:
        return { label: "Tenancy House", icon: Home, className: "bg-blue-50 text-blue-700" };
    }
  };

  const propertyType = getPropertyType(property.propertyType);
  const TypeIcon = propertyType.icon;

  return (
    <div className="bg-white rounded-lg p-4 shadow-sm border hover:shadow-md transition-shadow cursor-pointer">
      {property.photoUrls && property.photoUrls.length > 0 && (
        <img
          src={property.photoUrls[0]}
          alt={property.name}
          className="mb-3 h-24 w-full rounded-md object-cover"
        />
      )}
      <div className="flex items-start justify-between mb-3">
        <div className="flex-1">
          <h3 className="font-semibold text-gray-900">{property.name}</h3>
          <p className="text-sm text-gray-600">{property.address}</p>
          <div className="flex flex-wrap items-center mt-2 gap-2">
            <span className={`inline-flex items-center gap-1 rounded-full px-2 py-1 text-xs font-medium ${propertyType.className}`}>
              <TypeIcon className="h-3 w-3" /> {propertyType.label}
            </span>
            {getStatusBadge(property.status)}
            <span className="text-xs text-gray-500">{property.region}</span>
          </div>
        </div>
        <ChevronRight className="w-5 h-5 text-gray-400" />
      </div>
      <p className="border-t pt-3 text-xs text-gray-500">Open to view persisted unit and occupancy details.</p>
    </div>
  );
}
