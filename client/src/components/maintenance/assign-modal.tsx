import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/hooks/use-auth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";
import { apiRequest } from "@/lib/queryClient";
import { UserCheck, UserPlus } from "lucide-react";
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
  const [linkEmail, setLinkEmail] = useState("");
  const [linkName, setLinkName] = useState("");
  const [linkError, setLinkError] = useState("");

  const canManage = user?.role === "property_manager" || user?.role === "landlord";
  const staffKey = ["/api/properties", request.propertyId, "maintenance-staff"] as const;

  const { data: maintenanceStaff = [] } = useQuery<User[]>({
    queryKey: staffKey,
    enabled: open,
  });

  const assignMutation = useMutation({
    mutationFn: async () => {
      if (!selectedStaff) throw new Error("Please select a maintenance staff member");

      return apiRequest("PATCH", `/api/maintenance/${request.id}`, {
        assignedTo: selectedStaff,
        status: "open"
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

  const linkMutation = useMutation({
    mutationFn: async () => {
      const email = linkEmail.trim();
      if (!email) throw new Error("Enter the staff member's exact work email.");
      const res = await apiRequest("POST", `/api/properties/${request.propertyId}/maintenance-staff`, {
        email,
        name: linkName.trim() || undefined,
      });
      try { return await res.json(); } catch { return null; }
    },
    onSuccess: (result: any) => {
      setLinkError("");
      setLinkEmail("");
      setLinkName("");
      queryClient.invalidateQueries({ queryKey: staffKey });
      toast({
        title: result?.temporaryPassword ? "Staff invited" : "Staff linked",
        description: !result?.temporaryPassword
          ? "The staff account is now eligible for this property."
          : result.inviteEmailSent
            ? "Account created — an invitation email was sent to the new staff account."
            : `Account created — share this one-time temporary password securely: ${result.temporaryPassword}`,
      });
    },
    onError: (error: any) => {
      setLinkError(error?.message || "Could not link that staff account.");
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
                {maintenanceStaff.length ? maintenanceStaff.map((staff) => (
                  <SelectItem key={staff.id} value={staff.id}>
                    <div className="flex items-center">
                      <UserCheck className="w-4 h-4 mr-2" />
                      {staff.name}
                    </div>
                  </SelectItem>
                )) : <p className="p-3 text-sm text-muted-foreground">No maintenance staff linked to this property yet.</p>}
              </SelectContent>
            </Select>
            <p className="mt-1 text-xs text-muted-foreground">
              Only maintenance staff linked to this property are eligible for assignment.
            </p>
          </div>

          {canManage && (
            <div className="rounded-md border border-dashed p-3">
              <Label className="text-sm font-medium text-gray-700">Invite maintenance staff</Label>
              <p className="mt-1 text-xs text-muted-foreground">
                If a staff account already exists for this email, it's linked to this property. Otherwise a new account is created and invited — enter their name too.
              </p>
              <div className="mt-2 space-y-2">
                <Input
                  value={linkName}
                  placeholder="Staff member's name (for a new account)"
                  onChange={(e) => { setLinkName(e.target.value); if (linkError) setLinkError(""); }}
                  disabled={linkMutation.isPending}
                  data-testid="input-link-staff-name"
                />
                <div className="flex items-center gap-2">
                  <Input
                    type="email"
                    value={linkEmail}
                    placeholder="staff@company.com"
                    onChange={(e) => { setLinkEmail(e.target.value); if (linkError) setLinkError(""); }}
                    disabled={linkMutation.isPending}
                    data-testid="input-link-staff-email"
                  />
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => linkMutation.mutate()}
                    disabled={!linkEmail.trim() || linkMutation.isPending}
                    data-testid="button-link-staff"
                  >
                    <UserPlus className="mr-1 h-4 w-4" />
                    {linkMutation.isPending ? "Inviting…" : "Invite"}
                  </Button>
                </div>
              </div>
              {linkError && <p className="mt-2 text-xs text-destructive" data-testid="text-link-error">{linkError}</p>}
            </div>
          )}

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
