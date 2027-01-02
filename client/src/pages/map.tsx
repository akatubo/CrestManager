import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/hooks/use-auth";
import { Header } from "@/components/layout/header";
import { BottomNavigation } from "@/components/layout/bottom-navigation";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { MapPin, Navigation, Clock, AlertTriangle } from "lucide-react";
import { showDate } from "@/lib/format";
import type { MaintenanceRequest } from "@shared/schema";

export default function Map() {
  const { user } = useAuth();

  const { data: requests = [], isLoading } = useQuery<MaintenanceRequest[]>({
    queryKey: ["/api/maintenance"],
  });

  const openRequests = requests.filter(request => request.status === "open" || request.status === "in_progress");

  const getPriorityColor = (priority: string) => {
    switch (priority) {
      case "high": return "bg-red-500";
      case "medium": return "bg-yellow-500";
      case "low": return "bg-green-500";
      default: return "bg-gray-500";
    }
  };

  if (isLoading) {
    return (
      <div className="app-container">
        <Header title="Map View" showBack={true} />
        <div className="p-4 pb-nav">
          <div className="animate-pulse">
            <div className="h-64 bg-gray-200 rounded-lg mb-4"></div>
            <div className="space-y-4">
              {[...Array(3)].map((_, i) => (
                <div key={i} className="h-20 bg-gray-200 rounded-lg"></div>
              ))}
            </div>
          </div>
        </div>
        <BottomNavigation role="maintenance_staff" active="map" />
      </div>
    );
  }

  return (
    <div className="app-container">
      <Header 
        title="Map View" 
        showBack={true}
        bgColor="bg-maintenance"
      />
      
      <div className="p-4 pb-nav">
        {/* Map Placeholder */}
        <Card className="mb-6">
          <CardContent className="p-0">
            <div className="h-64 bg-gradient-to-br from-blue-50 to-green-50 rounded-lg flex items-center justify-center relative overflow-hidden">
              <div className="text-center z-10">
                <MapPin className="w-12 h-12 text-maintenance mx-auto mb-2" />
                <h3 className="font-semibold text-gray-900 mb-1">Interactive Map</h3>
                <p className="text-sm text-gray-600">
                  Map integration coming soon
                </p>
              </div>
              {/* Decorative elements */}
              <div className="absolute top-4 left-4 w-3 h-3 bg-red-500 rounded-full animate-pulse"></div>
              <div className="absolute top-12 right-8 w-2 h-2 bg-yellow-500 rounded-full animate-pulse"></div>
              <div className="absolute bottom-8 left-12 w-2 h-2 bg-green-500 rounded-full animate-pulse"></div>
            </div>
          </CardContent>
        </Card>

        {/* Location-based Work Orders */}
        <div className="mb-4">
          <h3 className="font-semibold text-gray-900 mb-3">
            Active Work Orders ({openRequests.length})
          </h3>
        </div>

        {openRequests.length === 0 ? (
          <div className="text-center py-8">
            <div className="text-gray-400 mb-4">
              <Navigation className="w-12 h-12 mx-auto" />
            </div>
            <h3 className="text-lg font-semibold text-gray-900 mb-2">
              No active work orders
            </h3>
            <p className="text-gray-600">
              All work orders have been completed
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {openRequests.map((request) => (
              <Card key={request.id} className="hover:shadow-md transition-shadow">
                <CardContent className="p-4">
                  <div className="flex items-start space-x-3">
                    <div className="flex-shrink-0">
                      <div className={`w-3 h-3 rounded-full ${getPriorityColor(request.priority)} mt-2`}></div>
                    </div>
                    
                    <div className="flex-1 min-w-0">
                      <div className="flex items-start justify-between mb-2">
                        <div className="min-w-0">
                          <h4 className="font-medium text-gray-900 truncate">
                            {request.title}
                          </h4>
                          <p className="text-sm text-gray-600 mb-1">
                            {request.description.slice(0, 60)}...
                          </p>
                        </div>
                        <Badge className={`${getPriorityColor(request.priority)} text-white text-xs ml-2`}>
                          {request.priority}
                        </Badge>
                      </div>
                      
                      <div className="flex items-center justify-between">
                        <div className="flex items-center text-sm text-gray-500">
                          <MapPin className="w-4 h-4 mr-1" />
                          <span className="truncate">
                            {request.location || "Location not specified"}
                          </span>
                        </div>
                        
                        <div className="flex items-center text-xs text-gray-500">
                          <Clock className="w-3 h-3 mr-1" />
                          {showDate(request.createdAt)}
                        </div>
                      </div>
                      
                      <div className="flex justify-end mt-3">
                        <Button size="sm" variant="outline" className="text-maintenance border-maintenance">
                          <Navigation className="w-3 h-3 mr-1" />
                          Navigate
                        </Button>
                      </div>
                    </div>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        )}
      </div>

      <BottomNavigation role="maintenance_staff" active="map" />
    </div>
  );
}