import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/hooks/use-auth";
import { Header } from "@/components/layout/header";
import { BottomNavigation } from "@/components/layout/bottom-navigation";
import { MaintenanceCard } from "@/components/maintenance/maintenance-card";
import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { AlertCircle, Wrench } from "lucide-react";
import type { MaintenanceRequest } from "@shared/schema";

export default function Maintenance() {
  const { user } = useAuth();
  const [statusFilter, setStatusFilter] = useState<string>("all");

  const { data: requests = [], isLoading, isError, refetch } = useQuery<MaintenanceRequest[]>({
    queryKey: ["/api/maintenance"],
  });

  const filteredRequests = requests.filter((request) => {
    if (statusFilter === "all") return true;
    if (statusFilter === "active") {
      return request.status === "scheduled" || request.status === "in_progress";
    }
    if (statusFilter === "history") {
      return request.status === "completed" || request.status === "closed";
    }
    return request.status === "open";
  });

  const statusCounts = {
    all: requests.length,
    open: requests.filter(r => r.status === "open").length,
    active: requests.filter(r => r.status === "scheduled" || r.status === "in_progress").length,
    history: requests.filter(r => r.status === "completed" || r.status === "closed").length,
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
        subtitle="Portfolio work-order queue"
        showBack={true}
        bgColor={user?.role === "landlord" ? "bg-landlord" : "bg-manager"}
      />

      <div className="p-4 pb-nav">
        {isError && (
          <div className="mb-4 flex items-center justify-between gap-3 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800">
            <span className="flex items-center gap-2">
              <AlertCircle className="h-4 w-4" />
              The work-order queue could not load.
            </span>
            <Button variant="outline" size="sm" onClick={() => refetch()}>Retry</Button>
          </div>
        )}

        {/* Status Tabs */}
        <Tabs value={statusFilter} onValueChange={setStatusFilter} className="mb-6">
          <TabsList className="grid grid-cols-4 w-full">
            <TabsTrigger value="all" className="text-xs">
              All ({statusCounts.all})
            </TabsTrigger>
            <TabsTrigger value="open" className="text-xs">
              Open ({statusCounts.open})
            </TabsTrigger>
            <TabsTrigger value="active" className="text-xs">
              Active ({statusCounts.active})
            </TabsTrigger>
            <TabsTrigger value="history" className="text-xs">
              History ({statusCounts.history})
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
