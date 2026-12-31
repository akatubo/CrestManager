import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/hooks/use-auth";
import { Header } from "@/components/layout/header";
import { BottomNavigation } from "@/components/layout/bottom-navigation";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/hooks/use-toast";
import { apiRequest } from "@/lib/queryClient";
import { Check, ShieldCheck, X } from "lucide-react";
import type { User } from "@shared/schema";

function ReviewCard({ person, roleLabel }: { person: User; roleLabel: string }) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [rejectReason, setRejectReason] = useState("");
  const [showReject, setShowReject] = useState(false);

  const reviewMutation = useMutation({
    mutationFn: async (approve: boolean) => {
      await apiRequest("POST", `/api/kyc/${person.id}/review`, {
        approve,
        reason: approve ? undefined : rejectReason.trim() || undefined,
      });
    },
    onSuccess: (_data, approve) => {
      queryClient.invalidateQueries({ queryKey: ["/api/kyc/pending"] });
      toast({
        title: approve ? "Verification approved" : "Verification rejected",
        description: `${person.name}'s submission has been ${approve ? "approved" : "rejected"}.`,
      });
      setShowReject(false);
      setRejectReason("");
    },
    onError: (error: Error) => {
      toast({ title: "Failed to submit review", description: error.message, variant: "destructive" });
    },
  });

  return (
    <Card>
      <CardContent className="p-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="font-medium text-gray-900">{person.name}</p>
            <p className="text-sm text-muted-foreground">{person.email}</p>
          </div>
          <Badge variant="secondary">{roleLabel}</Badge>
        </div>

        {(
          <a
            href={`/api/kyc/${person.id}/document`}
            target="_blank"
            rel="noreferrer"
            className="mt-3 block overflow-hidden rounded-lg border"
          >
            <img src={`/api/kyc/${person.id}/document`} alt="Submitted document" className="max-h-64 w-full object-contain" />
          </a>
        )}

        {showReject ? (
          <div className="mt-3 space-y-2">
            <Input
              placeholder="Reason for rejection"
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
            />
            <div className="flex gap-2">
              <Button
                size="sm"
                variant="destructive"
                disabled={reviewMutation.isPending}
                onClick={() => reviewMutation.mutate(false)}
              >
                Confirm Reject
              </Button>
              <Button size="sm" variant="outline" onClick={() => setShowReject(false)}>
                Cancel
              </Button>
            </div>
          </div>
        ) : (
          <div className="mt-3 flex gap-2">
            <Button
              size="sm"
              className="bg-green-600 text-white hover:bg-green-700"
              disabled={reviewMutation.isPending}
              onClick={() => reviewMutation.mutate(true)}
            >
              <Check className="mr-1 h-4 w-4" />
              Approve
            </Button>
            <Button size="sm" variant="destructive" onClick={() => setShowReject(true)}>
              <X className="mr-1 h-4 w-4" />
              Reject
            </Button>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

export default function KycReview() {
  const { user } = useAuth();
  const { data, isLoading } = useQuery<{ tenants: User[]; staff: User[] }>({
    queryKey: ["/api/kyc/pending"],
  });

  const tenants = data?.tenants ?? [];
  const staff = data?.staff ?? [];
  const total = tenants.length + staff.length;

  return (
    <div className="app-container">
      <Header title="Pending Verifications" subtitle={`${total} awaiting review`} showBack bgColor={user?.role === "landlord" ? "bg-landlord" : "bg-manager"} />

      <div className="p-4 pb-nav space-y-3">
        {isLoading ? (
          <div className="text-center py-8 text-gray-500">Loading…</div>
        ) : total === 0 ? (
          <Card>
            <CardContent className="p-8 text-center">
              <ShieldCheck className="mx-auto mb-3 h-10 w-10 text-muted-foreground" />
              <p className="text-gray-500">Nothing pending review right now.</p>
            </CardContent>
          </Card>
        ) : (
          <>
            {tenants.map((t) => (
              <ReviewCard key={t.id} person={t} roleLabel="Tenant" />
            ))}
            {staff.map((s) => (
              <ReviewCard key={s.id} person={s} roleLabel="Maintenance Staff" />
            ))}
          </>
        )}
      </div>

      <BottomNavigation role={user?.role || "property_manager"} active="" />
    </div>
  );
}
