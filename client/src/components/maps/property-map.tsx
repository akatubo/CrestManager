import { useEffect, useRef, useState } from "react";
import { Loader } from "@googlemaps/js-api-loader";
import type { Property } from "@shared/schema";

interface PropertyMapProps {
  properties: Property[];
  onPropertySelect?: (property: Property) => void;
  height?: string;
  center?: { lat: number; lng: number };
}

export function PropertyMap({ 
  properties, 
  onPropertySelect, 
  height = "400px",
  center = { lat: 9.0765, lng: 7.3986 } // Default to Abuja, Nigeria
}: PropertyMapProps) {
  const mapRef = useRef<HTMLDivElement>(null);
  const [map, setMap] = useState<any>(null);
  const [isLoaded, setIsLoaded] = useState<boolean | null>(null);
  const markersRef = useRef<any[]>([]);

  useEffect(() => {
    const initMap = async () => {
      if (!import.meta.env.VITE_GOOGLE_MAPS_API_KEY) {
        console.error("Google Maps API key not found");
        return;
      }

      // Wait for the DOM element to be available
      if (!mapRef.current) {
        setTimeout(initMap, 100);
        return;
      }

      try {
        const loader = new Loader({
          apiKey: import.meta.env.VITE_GOOGLE_MAPS_API_KEY,
          version: "weekly",
          libraries: ["places"]
        });

        const google = await loader.load();
        
        // Double-check the element is still available
        if (!mapRef.current) return;

        const mapInstance = new (google as any).maps.Map(mapRef.current, {
          center: center,
          zoom: 10,
          disableDefaultUI: false,
          gestureHandling: "greedy",
          styles: [
            {
              featureType: "poi",
              elementType: "labels",
              stylers: [{ visibility: "off" }]
            }
          ]
        });

        setMap(mapInstance);
        setIsLoaded(true);
        console.log("Google Maps loaded successfully");
      } catch (error) {
        console.error("Error loading Google Maps:", error);
        setIsLoaded(false);
      }
    };

    // Add a small delay to ensure DOM is ready
    const timer = setTimeout(initMap, 100);
    return () => clearTimeout(timer);
  }, [center]);

  useEffect(() => {
    if (!map || !isLoaded) return;

    // Clear existing markers
    markersRef.current.forEach(marker => marker.setMap(null));
    markersRef.current = [];

    // Add markers for each property
    properties.forEach((property) => {
      if (!property.location) return;

      const marker = new (window as any).google.maps.Marker({
        position: { lat: property.location.lat, lng: property.location.lng },
        map: map,
        title: property.name,
        icon: {
          url: "data:image/svg+xml," + encodeURIComponent(`
            <svg width="32" height="32" viewBox="0 0 32 32" fill="none" xmlns="http://www.w3.org/2000/svg">
              <path d="M16 0C10.4772 0 6 4.47715 6 10C6 17.5 16 32 16 32C16 32 26 17.5 26 10C26 4.47715 21.5228 0 16 0Z" fill="#8B5CF6"/>
              <circle cx="16" cy="10" r="4" fill="white"/>
            </svg>
          `),
          scaledSize: new (window as any).google.maps.Size(32, 32),
          anchor: new (window as any).google.maps.Point(16, 32)
        }
      });

      // Create info window
      const infoWindow = new (window as any).google.maps.InfoWindow({
        content: `
          <div style="padding: 8px; min-width: 200px;">
            <h3 style="margin: 0 0 8px 0; font-size: 16px; font-weight: 600; color: #1f2937;">${property.name}</h3>
            <p style="margin: 0 0 4px 0; color: #6b7280; font-size: 14px;">${property.address}</p>
            <p style="margin: 0 0 8px 0; color: #6b7280; font-size: 12px;">Region: ${property.region}</p>
            <div style="display: flex; align-items: center; gap: 8px;">
              <span style="background: ${property.status === 'active' ? '#10b981' : '#f59e0b'}; color: white; padding: 2px 8px; border-radius: 12px; font-size: 12px; text-transform: capitalize;">
                ${property.status}
              </span>
            </div>
          </div>
        `
      });

      marker.addListener("click", () => {
        infoWindow.open(map, marker);
        if (onPropertySelect) {
          onPropertySelect(property);
        }
      });

      markersRef.current.push(marker);
    });

    // Adjust map bounds to fit all markers
    if (properties.length > 0 && properties.some(p => p.location)) {
      const bounds = new (window as any).google.maps.LatLngBounds();
      properties.forEach(property => {
        if (property.location) {
          bounds.extend({ lat: property.location.lat, lng: property.location.lng });
        }
      });
      map.fitBounds(bounds);
      
      // Ensure minimum zoom level
      const listener = (window as any).google.maps.event.addListener(map, "idle", () => {
        if (map.getZoom() > 15) map.setZoom(15);
        (window as any).google.maps.event.removeListener(listener);
      });
    }
  }, [map, properties, isLoaded, onPropertySelect]);

  return (
    <div className="relative w-full">
      <div 
        ref={mapRef} 
        style={{ height, width: "100%" }}
        className="rounded-lg border bg-gray-100"
        id="google-map-container"
      />
      {isLoaded === null && (
        <div 
          className="absolute inset-0 bg-gray-100 rounded-lg flex items-center justify-center z-10"
          style={{ height }}
        >
          <div className="text-center">
            <div className="animate-spin w-8 h-8 border-4 border-purple-600 border-t-transparent rounded-full mx-auto mb-2"></div>
            <p className="text-sm text-gray-600">Loading map...</p>
          </div>
        </div>
      )}
      {isLoaded === false && (
        <div 
          className="absolute inset-0 bg-red-50 rounded-lg flex items-center justify-center z-10 border border-red-200"
          style={{ height }}
        >
          <div className="text-center">
            <p className="text-sm text-red-600 mb-2">Map failed to load</p>
            <p className="text-xs text-red-500">Please check your internet connection</p>
            <button 
              onClick={() => window.location.reload()} 
              className="mt-2 px-3 py-1 bg-red-100 text-red-700 rounded text-xs hover:bg-red-200"
            >
              Reload Page
            </button>
          </div>
        </div>
      )}
    </div>
  );
}