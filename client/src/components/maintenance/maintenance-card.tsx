import { useMutation } from "@tanstack/react-query";
import { Photos } from "@/components/app/photos";
import { Facts, SaveError, Status } from "@/components/app/ui";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/hooks/use-auth";
import { money, showDate, showTime } from "@/lib/format";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { PRIORITY, REPAIR_STATUS } from "@/lib/records";
import type { MaintenanceRequest } from "@shared/schema";

/** A job as the person doing it sees it. Managers and landlords use the repair page. */
export function MaintenanceCard({ request: row }: { request: MaintenanceRequest }) {
  const { user } = useAuth(), { toast } = useToast();
  const start = useMutation({ mutationFn: () => apiRequest("PATCH", `/api/maintenance/${row.id}`, { status: "in_progress" }), onSuccess: () => { queryClient.invalidateQueries({ queryKey: ["/api/maintenance"] }); toast({ title: "Work started" }); } });
  const waits = !!row.estimatedCost && Number(row.estimatedCost) > Number(row.approvedCost ?? 0), mine = row.assignedTo === user?.id, notStarted = row.status === "open" || row.status === "scheduled";
  const photos = Array.isArray(row.photos) ? (row.photos as unknown[]).filter((url): url is string => typeof url === "string") : [];
  return (
    <article className="space-y-3 rounded-xl border bg-card p-4">
      <div className="flex flex-wrap gap-2"><Status tone={PRIORITY[row.priority].tone}>{PRIORITY[row.priority].label}</Status><Status tone={REPAIR_STATUS[row.status].tone}>{REPAIR_STATUS[row.status].label}</Status></div>
      <div><h3 className="break-words font-semibold">{row.title}</h3><p className="mt-1 break-words text-sm text-muted-foreground">{row.description}</p></div>
      <Facts className="border-t" items={[!!row.location && ["Where", row.location], ["Reported", showDate(row.createdAt)], !!row.scheduledDate && ["Planned", showTime(row.scheduledDate)], !!row.estimatedCost && ["Estimate", money(row.estimatedCost)], !!row.actualCost && ["Cost", money(row.actualCost)]]} />
      {photos.length > 0 && <Photos urls={photos} of={row.title} />}
      {waits && notStarted && <p className="rounded-lg bg-amber-100 p-3 text-sm text-amber-700">Waiting for the landlord to approve this cost. Work can't start yet.</p>}
      <SaveError error={start.error} />
      {mine && notStarted && <Button disabled={start.isPending || waits} onClick={() => start.mutate()}>{start.isPending ? "Starting…" : "Start work"}</Button>}
      {mine && row.status === "in_progress" && <p className="text-sm text-muted-foreground">Finish this job from Work Orders.</p>}
    </article>
  );
}
