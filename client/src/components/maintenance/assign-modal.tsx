import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/hooks/use-auth";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";
import { apiRequest } from "@/lib/queryClient";
import { UserCheck } from "lucide-react";
import type { MaintenanceRequest, User } from "@shared/schema";

interface AssignModalProps {
  request: MaintenanceRequest;
  children: React.ReactNode;
}

export function AssignModal({ request, children }: AssignModalProps) {
  const { user } = useAuth();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [selectedStaff, setSelectedStaff] = useState<string>("");
  const [open, setOpen] = useState(false);

  const { data: maintenanceStaff = [] } = useQuery<User[]>({
    queryKey: ["/api/users", "maintenance_staff"],
    enabled: open,
  });

  const assignMutation = useMutation({
    mutationFn: async () => {
      if (!selectedStaff) throw new Error("Please select a maintenance staff member");
      
      return apiRequest(`/api/maintenance/${request.id}`, "PATCH", { 
        assignedTo: selectedStaff,
        status: "in_progress" 
      });
    },
    onSuccess: () => {
      toast({
        title: "Request Assigned",
        description: "Maintenance request has been assigned successfully.",
      });
      queryClient.invalidateQueries({ queryKey: ["/api/maintenance"] });
      setOpen(false);
      setSelectedStaff("");
    },
    onError: (error: any) => {
      toast({
        title: "Assignment Failed",
        description: error.message || "Failed to assign maintenance request.",
        variant: "destructive",
      });
    },
  });

  const handleAssign = () => {
    assignMutation.mutate();
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        {children}
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Assign Maintenance Request</DialogTitle>
        </DialogHeader>
        
        <div className="space-y-4">
          <div>
            <h4 className="font-medium text-gray-900 mb-2">{request.title}</h4>
            <p className="text-sm text-gray-600">{request.description}</p>
          </div>
          
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-2">
              Assign to Maintenance Staff
            </label>
            <Select value={selectedStaff} onValueChange={setSelectedStaff}>
              <SelectTrigger data-testid="select-maintenance-staff">
                <SelectValue placeholder="Select maintenance staff member" />
              </SelectTrigger>
              <SelectContent>
                {maintenanceStaff.map((staff) => (
                  <SelectItem key={staff.id} value={staff.id}>
                    <div className="flex items-center">
                      <UserCheck className="w-4 h-4 mr-2" />
                      {staff.name}
                    </div>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          
          <div className="flex justify-end space-x-2">
            <Button 
              variant="outline" 
              onClick={() => setOpen(false)}
              disabled={assignMutation.isPending}
            >
              Cancel
            </Button>
            <Button 
              onClick={handleAssign}
              disabled={!selectedStaff || assignMutation.isPending}
              className="bg-manager text-white"
              data-testid="button-assign-request"
            >
              {assignMutation.isPending ? "Assigning..." : "Assign Request"}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}