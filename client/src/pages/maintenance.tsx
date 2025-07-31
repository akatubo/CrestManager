import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/hooks/use-auth";
import { Header } from "@/components/layout/header";
import { BottomNavigation } from "@/components/layout/bottom-navigation";
import { MaintenanceCard } from "@/components/maintenance/maintenance-card";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Filter, Wrench } from "lucide-react";
import type { MaintenanceRequest } from "@shared/schema";

export default function Maintenance() {
  const { user } = useAuth();
  const [statusFilter, setStatusFilter] = useState<string>("all");

  const { data: requests = [], isLoading } = useQuery<MaintenanceRequest[]>({
    queryKey: ["/api/maintenance"],
  });

  const filteredRequests = requests.filter((request) => {
    if (statusFilter === "all") return true;
    return request.status === statusFilter;
  });

  const statusCounts = {
    all: requests.length,
    open: requests.filter(r => r.status === "open").length,
    in_progress: requests.filter(r => r.status === "in_progress").length,
    closed: requests.filter(r => r.status === "closed").length,
  };

  if (isLoading) {
    return (
      <div className="app-container">
        <Header title="Maintenance" showBack={true} />
        <div className="p-4 pb-nav">
          <div className="space-y-4">
            {[...Array(3)].map((_, i) => (
              <div key={i} className="bg-white rounded-lg p-4 shadow-sm border animate-pulse">
                <div className="flex space-x-2 mb-3">
                  <div className="h-5 w-16 bg-gray-200 rounded-full"></div>
                  <div className="h-5 w-12 bg-gray-200 rounded-full"></div>
                </div>
                <div className="h-4 bg-gray-200 rounded mb-2"></div>
                <div className="h-3 bg-gray-200 rounded mb-4"></div>
                <div className="h-16 bg-gray-200 rounded"></div>
              </div>
            ))}
          </div>
        </div>
        <BottomNavigation role={user?.role || "property_manager"} active="maintenance" />
      </div>
    );
  }

  return (
    <div className="app-container">
      <Header 
        title="Maintenance" 
        showBack={true}
        action={
          <Button variant="ghost" size="sm">
            <Filter className="w-4 h-4" />
          </Button>
        }
      />

      <div className="p-4 pb-nav">
        {/* Status Tabs */}
        <Tabs value={statusFilter} onValueChange={setStatusFilter} className="mb-6">
          <TabsList className="grid grid-cols-4 w-full">
            <TabsTrigger value="all" className="text-xs">
              All ({statusCounts.all})
            </TabsTrigger>
            <TabsTrigger value="open" className="text-xs">
              Open ({statusCounts.open})
            </TabsTrigger>
            <TabsTrigger value="in_progress" className="text-xs">
              Progress ({statusCounts.in_progress})
            </TabsTrigger>
            <TabsTrigger value="closed" className="text-xs">
              Closed ({statusCounts.closed})
            </TabsTrigger>
          </TabsList>
        </Tabs>

        {/* Maintenance Requests */}
        {filteredRequests.length === 0 ? (
          <div className="text-center py-12">
            <div className="text-gray-400 mb-4">
              <Wrench className="w-16 h-16 mx-auto" />
            </div>
            <h3 className="text-lg font-semibold text-gray-900 mb-2">
              No maintenance requests
            </h3>
            <p className="text-gray-600">
              {statusFilter === "all" 
                ? "No maintenance requests have been submitted yet"
                : `No ${statusFilter.replace("_", " ")} requests found`
              }
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            {filteredRequests.map((request) => (
              <MaintenanceCard key={request.id} request={request} />
            ))}
          </div>
        )}
      </div>

      <BottomNavigation role={user?.role || "property_manager"} active="maintenance" />
    </div>
  );
}
