import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { useAuth } from "@/hooks/use-auth";
import { Header } from "@/components/layout/header";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useToast } from "@/hooks/use-toast";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { AlertTriangle, Clock, ShieldCheck, Upload } from "lucide-react";

export default function KycVerification() {
  const { user, logoutMutation } = useAuth();
  const { toast } = useToast();
  const [file, setFile] = useState<File | null>(null);

  const submitMutation = useMutation({
    mutationFn: async () => {
      if (!file) throw new Error("Choose a document to upload first.");

      const formData = new FormData();
      formData.append("file", file);
      const uploadRes = await fetch("/api/upload", {
        method: "POST",
        credentials: "include",
        body: formData,
      });
      if (!uploadRes.ok) {
        const text = await uploadRes.text();
        throw new Error(text || "Upload failed");
      }
      const { path } = await uploadRes.json();

      const res = await apiRequest("POST", "/api/kyc/submit", { documentUrl: path });
      return res.json();
    },
    onSuccess: (updated) => {
      queryClient.setQueryData(["/api/user"], updated);
      setFile(null);
      toast({
        title: "Submitted for review",
        description: "Your document has been submitted. You'll be notified once it's reviewed.",
      });
    },
    onError: (error: Error) => {
      toast({
        title: "Submission failed",
        description: error.message,
        variant: "destructive",
      });
    },
  });

  const status = user?.kycStatus ?? "not_submitted";

  return (
    <div className="app-container">
      <Header
        title="Identity Verification"
        subtitle="Required to continue"
        action={
          <Button variant="ghost" size="sm" className="text-white hover:bg-white/20" onClick={() => logoutMutation.mutate()}>
            Sign Out
          </Button>
        }
      />

      <div className="p-4">
        {status === "pending" ? (
          <Card>
            <CardContent className="p-6 text-center">
              <Clock className="mx-auto mb-3 h-10 w-10 text-muted-foreground" />
              <h2 className="font-semibold">Your verification is under review</h2>
              <p className="mt-2 text-sm text-muted-foreground">
                A property manager or landlord will review your document shortly. You'll get full access once it's approved.
              </p>
            </CardContent>
          </Card>
        ) : (
          <Card>
            <CardContent className="p-6">
              <ShieldCheck className="mb-3 h-8 w-8 text-primary" />
              <h2 className="font-semibold">Verify your identity to continue</h2>
              <p className="mt-1 text-sm text-muted-foreground">
                Upload a photo of a government-issued ID or proof of address. A property manager or landlord will review it.
              </p>

              {status === "rejected" && (
                <div className="mt-4 flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/5 p-3">
                  <AlertTriangle className="mt-0.5 h-4 w-4 text-destructive" />
                  <div>
                    <p className="text-sm font-medium text-destructive">Your last submission was rejected</p>
                    {user?.kycRejectionReason && (
                      <p className="mt-1 text-sm text-muted-foreground">{user.kycRejectionReason}</p>
                    )}
                    <p className="mt-1 text-sm text-muted-foreground">Please upload a new document below.</p>
                  </div>
                </div>
              )}

              <div className="mt-4 space-y-3">
                <Input
                  type="file"
                  accept="image/*"
                  onChange={(e) => setFile(e.target.files?.[0] ?? null)}
                />
                <Button
                  className="w-full"
                  disabled={!file || submitMutation.isPending}
                  onClick={() => submitMutation.mutate()}
                >
                  <Upload className="mr-2 h-4 w-4" />
                  {submitMutation.isPending ? "Submitting…" : "Submit for Verification"}
                </Button>
              </div>
            </CardContent>
          </Card>
        )}
      </div>
    </div>
  );
}
