import { useEffect, useRef, useState } from "react";
import type { Property } from "@shared/schema";

interface SimpleMapProps {
  properties: Property[];
  onPropertySelect?: (property: Property) => void;
  height?: string;
  center?: { lat: number; lng: number };
}

export function SimpleMap({ 
  properties, 
  onPropertySelect, 
  height = "400px",
  center = { lat: 9.0765, lng: 7.3986 }
}: SimpleMapProps) {
  const mapRef = useRef<HTMLDivElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    // Simple fallback - show a static map with property list
    const timer = setTimeout(() => {
      setIsLoading(false);
      if (!import.meta.env.VITE_GOOGLE_MAPS_API_KEY) {
        setError("Google Maps API key not configured");
      }
    }, 1000);

    return () => clearTimeout(timer);
  }, []);

  if (isLoading) {
    return (
      <div 
        className="bg-gray-100 rounded-lg flex items-center justify-center border"
        style={{ height }}
      >
        <div className="text-center">
          <div className="animate-spin w-8 h-8 border-4 border-purple-600 border-t-transparent rounded-full mx-auto mb-2"></div>
          <p className="text-sm text-gray-600">Loading map...</p>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div 
        className="bg-red-50 rounded-lg flex items-center justify-center border border-red-200"
        style={{ height }}
      >
        <div className="text-center">
          <p className="text-sm text-red-600 mb-2">Map unavailable</p>
          <p className="text-xs text-red-500">{error}</p>
        </div>
      </div>
    );
  }

  // Simple fallback map view - show properties as a list with coordinates
  return (
    <div 
      className="bg-gray-50 rounded-lg border overflow-hidden"
      style={{ height }}
    >
      <div className="h-full overflow-y-auto p-4">
        <h3 className="text-lg font-semibold mb-4 text-gray-900">Property Locations</h3>
        {properties.length === 0 ? (
          <div className="text-center py-8">
            <p className="text-gray-600">No properties to display</p>
          </div>
        ) : (
          <div className="space-y-3">
            {properties.map((property) => (
              <div 
                key={property.id}
                className="bg-white p-3 rounded border hover:shadow-sm cursor-pointer transition-shadow"
                onClick={() => onPropertySelect?.(property)}
              >
                <div className="flex items-start justify-between">
                  <div>
                    <h4 className="font-medium text-gray-900">{property.name}</h4>
                    <p className="text-sm text-gray-600">{property.address}</p>
                    <p className="text-xs text-gray-500 mt-1">
                      {property.region}
                      {property.location && (
                        <span className="ml-2">
                          📍 {property.location.lat.toFixed(4)}, {property.location.lng.toFixed(4)}
                        </span>
                      )}
                    </p>
                  </div>
                  <span className={`px-2 py-1 text-xs rounded-full ${
                    property.status === 'active' ? 'bg-green-100 text-green-800' :
                    property.status === 'under_maintenance' ? 'bg-yellow-100 text-yellow-800' :
                    'bg-gray-100 text-gray-800'
                  }`}>
                    {property.status.replace('_', ' ')}
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}