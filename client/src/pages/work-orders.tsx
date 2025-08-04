import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { useAuth } from "@/hooks/use-auth";
import { Header } from "@/components/layout/header";
import { BottomNavigation } from "@/components/layout/bottom-navigation";
import { MaintenanceCard } from "@/components/maintenance/maintenance-card";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Filter, Wrench, Clock, CheckCircle, AlertTriangle } from "lucide-react";
import { queryClient, apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import type { MaintenanceRequest } from "@shared/schema";

export default function WorkOrders() {
  const { user } = useAuth();
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const { toast } = useToast();

  const { data: requests = [], isLoading } = useQuery<MaintenanceRequest[]>({
    queryKey: ["/api/maintenance"],
  });

  const updateStatusMutation = useMutation({
    mutationFn: async ({ id, status }: { id: string; status: string }) => {
      return apiRequest(`/api/maintenance/${id}`, "PATCH", { status });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/maintenance"] });
      toast({
        title: "Status Updated",
        description: "Work order status has been updated successfully.",
      });
    },
    onError: () => {
      toast({
        title: "Error",
        description: "Failed to update work order status.",
        variant: "destructive",
      });
    },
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

  const handleStatusUpdate = (id: string, status: string) => {
    updateStatusMutation.mutate({ id, status });
  };

  const getPriorityColor = (priority: string) => {
    switch (priority) {
      case "high": return "bg-red-500";
      case "medium": return "bg-yellow-500";
      case "low": return "bg-green-500";
      default: return "bg-gray-500";
    }
  };

  const getStatusColor = (status: string) => {
    switch (status) {
      case "open": return "bg-blue-500";
      case "in_progress": return "bg-yellow-500";
      case "closed": return "bg-green-500";
      default: return "bg-gray-500";
    }
  };

  if (isLoading) {
    return (
      <div className="app-container">
        <Header title="Work Orders" showBack={true} />
        <div className="p-4 pb-nav">
          <div className="space-y-4">
            {[...Array(3)].map((_, i) => (
              <div key={i} className="bg-white rounded-lg p-4 shadow-sm border animate-pulse">
                <div className="h-4 bg-gray-200 rounded mb-2"></div>
                <div className="h-3 bg-gray-200 rounded mb-2"></div>
                <div className="h-3 bg-gray-200 rounded w-1/2"></div>
              </div>
            ))}
          </div>
        </div>
        <BottomNavigation role="maintenance_staff" active="work-orders" />
      </div>
    );
  }

  return (
    <div className="app-container">
      <Header 
        title="Work Orders" 
        showBack={true}
        bgColor="bg-maintenance"
      />
      
      <div className="p-4 pb-nav">
        {/* Status Filter Tabs */}
        <Tabs defaultValue="all" value={statusFilter} onValueChange={setStatusFilter} className="mb-6">
          <TabsList className="grid grid-cols-4 w-full">
            <TabsTrigger value="all" className="text-xs">
              All ({statusCounts.all})
            </TabsTrigger>
            <TabsTrigger value="open" className="text-xs">
              Open ({statusCounts.open})
            </TabsTrigger>
            <TabsTrigger value="in_progress" className="text-xs">
              In Progress ({statusCounts.in_progress})
            </TabsTrigger>
            <TabsTrigger value="closed" className="text-xs">
              Closed ({statusCounts.closed})
            </TabsTrigger>
          </TabsList>
        </Tabs>

        {/* Work Orders List */}
        {filteredRequests.length === 0 ? (
          <div className="text-center py-12">
            <div className="text-gray-400 mb-4">
              <Wrench className="w-16 h-16 mx-auto" />
            </div>
            <h3 className="text-lg font-semibold text-gray-900 mb-2">
              No work orders
            </h3>
            <p className="text-gray-600">
              {statusFilter === "all" 
                ? "No work orders have been assigned yet"
                : `No ${statusFilter.replace("_", " ")} orders found`
              }
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            {filteredRequests.map((request) => (
              <Card key={request.id} className="hover:shadow-md transition-shadow">
                <CardContent className="p-4">
                  <div className="flex items-start justify-between mb-3">
                    <div className="flex-1 min-w-0">
                      <h3 className="font-semibold text-gray-900 truncate mb-1">
                        {request.title}
                      </h3>
                      <p className="text-sm text-gray-600 mb-2">
                        {request.description}
                      </p>
                      <div className="flex items-center gap-2 mb-2">
                        <Badge className={`${getPriorityColor(request.priority)} text-white text-xs`}>
                          {request.priority}
                        </Badge>
                        <Badge className={`${getStatusColor(request.status)} text-white text-xs`}>
                          {request.status.replace("_", " ")}
                        </Badge>
                      </div>
                      {request.location && (
                        <p className="text-sm text-gray-500">
                          📍 {request.location}
                        </p>
                      )}
                    </div>
                  </div>
                  
                  <div className="flex justify-between items-center pt-3 border-t border-gray-100">
                    <span className="text-xs text-gray-500">
                      {new Date(request.createdAt).toLocaleDateString()}
                    </span>
                    
                    <div className="flex gap-2">
                      {request.status === "open" && (
                        <Button 
                          size="sm" 
                          className="bg-maintenance text-white"
                          onClick={() => handleStatusUpdate(request.id, "in_progress")}
                          disabled={updateStatusMutation.isPending}
                        >
                          Start Work
                        </Button>
                      )}
                      {request.status === "in_progress" && (
                        <Button 
                          size="sm" 
                          className="bg-green-600 text-white"
                          onClick={() => handleStatusUpdate(request.id, "closed")}
                          disabled={updateStatusMutation.isPending}
                        >
                          Complete
                        </Button>
                      )}
                    </div>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        )}
      </div>

      <BottomNavigation role="maintenance_staff" active="work-orders" />
    </div>
  );
}