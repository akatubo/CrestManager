import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/hooks/use-auth";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/hooks/use-toast";
import { apiRequest } from "@/lib/queryClient";
import { ChevronRight, Camera, Phone, MessageCircle } from "lucide-react";
import { AssignModal } from "./assign-modal";
import type { MaintenanceRequest } from "@shared/schema";

interface MaintenanceCardProps {
  request: MaintenanceRequest;
}

export function MaintenanceCard({ request }: MaintenanceCardProps) {
  const { user } = useAuth();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [isUpdating, setIsUpdating] = useState(false);

  const updateStatusMutation = useMutation({
    mutationFn: async (status: string) => {
      const response = await apiRequest("PATCH", `/api/maintenance/${request.id}`, { status });
      return response.json();
    },
    onSuccess: () => {
      toast({
        title: "Status Updated",
        description: "Maintenance request status has been updated.",
      });
      queryClient.invalidateQueries({ queryKey: ["/api/maintenance"] });
      setIsUpdating(false);
    },
    onError: (error: Error) => {
      toast({
        title: "Update Failed",
        description: error.message,
        variant: "destructive",
      });
      setIsUpdating(false);
    },
  });

  const assignMutation = useMutation({
    mutationFn: async () => {
      const response = await apiRequest("PATCH", `/api/maintenance/${request.id}`, { 
        assignedTo: user?.id,
        status: "in_progress" 
      });
      return response.json();
    },
    onSuccess: () => {
      toast({
        title: "Request Assigned",
        description: "You have been assigned to this maintenance request.",
      });
      queryClient.invalidateQueries({ queryKey: ["/api/maintenance"] });
    },
    onError: (error: Error) => {
      toast({
        title: "Assignment Failed",
        description: error.message,
        variant: "destructive",
      });
    },
  });

  const getPriorityBadge = (priority: string) => {
    switch (priority) {
      case "high":
        return <Badge className="priority-high">High Priority</Badge>;
      case "medium":
        return <Badge className="priority-medium">Medium Priority</Badge>;
      case "low":
        return <Badge className="priority-low">Low Priority</Badge>;
      default:
        return <Badge variant="secondary">{priority}</Badge>;
    }
  };

  const getStatusBadge = (status: string) => {
    switch (status) {
      case "open":
        return <Badge className="status-open">Open</Badge>;
      case "in_progress":
        return <Badge className="status-in-progress">In Progress</Badge>;
      case "closed":
        return <Badge className="status-closed">Closed</Badge>;
      default:
        return <Badge variant="secondary">{status.replace("_", " ")}</Badge>;
    }
  };

  const handleStatusUpdate = (newStatus: string) => {
    setIsUpdating(true);
    updateStatusMutation.mutate(newStatus);
  };

  const handleAssign = () => {
    assignMutation.mutate();
  };

  const getActionButtons = (): React.ReactNode => {
    if (user?.role === "property_manager") {
      if (request.status === "open") {
        return (
          <AssignModal request={request}>
            <Button
              size="sm"
              className="bg-manager text-white"
              data-testid="button-assign-maintenance"
            >
              Assign
            </Button>
          </AssignModal>
        );
      }
    }

    if (user?.role === "maintenance_staff") {
      if (request.status === "open" && request.assignedTo === user.id) {
        return (
          <Button
            size="sm"
            onClick={() => handleStatusUpdate("in_progress")}
            disabled={isUpdating}
            className="bg-info text-white"
          >
            Start Work
          </Button>
        );
      }
      
      if (request.status === "in_progress" && request.assignedTo === user.id) {
        return (
          <Button
            size="sm"
            onClick={() => handleStatusUpdate("closed")}
            disabled={isUpdating}
            className="bg-success text-white"
          >
            Complete
          </Button>
        );
      }
    }

    return null;
  };

  return (
    <div className="bg-white rounded-lg p-4 shadow-sm border">
      <div className="flex items-start justify-between mb-3">
        <div className="flex-1">
          <div className="flex items-center mb-2 space-x-2">
            {getPriorityBadge(request.priority)}
            {getStatusBadge(request.status)}
          </div>
          <h3 className="font-semibold text-gray-900">{request.title}</h3>
          <p className="text-sm text-gray-600">Unit Info • Property Name</p>
          <p className="text-xs text-gray-500 mt-1">
            {request.status === "closed" ? "Completed" : "Reported"} by {request.requestedBy.slice(-8)} • {" "}
            {new Date(request.createdAt).toLocaleDateString()}
          </p>
        </div>
        <ChevronRight className="w-5 h-5 text-gray-400" />
      </div>
      
      <p className="text-sm text-gray-700 mb-3">{request.description}</p>
      
      <div className="flex items-center justify-between">
        <div className="flex space-x-2">
          {getActionButtons()}
          
          {request.photos && Array.isArray(request.photos) && request.photos.length > 0 ? (
            <Button size="sm" variant="outline">
              <Camera className="w-4 h-4 mr-1" />
              Photos ({request.photos.length})
            </Button>
          ) : null}
        </div>
        
        <div className="flex items-center space-x-2">
          {request.status !== "closed" && (
            <>
              <Button variant="ghost" size="sm" className="text-manager p-1">
                <Phone className="w-4 h-4" />
              </Button>
              <Button variant="ghost" size="sm" className="text-manager p-1">
                <MessageCircle className="w-4 h-4" />
              </Button>
            </>
          )}
          
          <span className="text-xs text-gray-500">
            {request.status === "closed" ? "Completed" : "Est. 2 hours"}
          </span>
        </div>
      </div>
    </div>
  );
}
