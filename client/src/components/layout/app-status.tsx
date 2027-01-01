import { useEffect, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useLocation } from "wouter";
import { Bell, Download, RefreshCw, Share, WifiOff, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Switch } from "@/components/ui/switch";
import { useAuth } from "@/hooks/use-auth";
import { useToast } from "@/hooks/use-toast";
import { refresh, useFreshness } from "@/lib/freshness";
import { install, isIos, isPhone, pushIsOn, pushSupported, syncPush, turnOffPush, turnOnPush, useAppState } from "@/lib/pwa";

const DISMISSED = "crest-install-dismissed";

function InstallButton({ className }: { className?: string }) {
  const { canPrompt } = useAppState();
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button size="sm" className={className} onClick={() => (canPrompt ? void install() : setOpen(true))}>Install app</Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Install CrestManager</DialogTitle>
            <DialogDescription>Add it to your home screen to open it like any other app.</DialogDescription>
          </DialogHeader>
          <ol className="list-decimal space-y-3 pl-5 text-sm">
            {isIos ? <>
              <li>Tap the Share button <Share className="inline h-4 w-4" aria-hidden /> in your browser. You may need to tap the ••• menu first.</li>
              <li>Choose <strong>Add to Home Screen</strong>.</li>
            </> : <>
              <li>Open your browser's menu, usually ⋮ or ☰.</li>
              <li>Choose <strong>Install app</strong> or <strong>Add to Home screen</strong>.</li>
            </>}
            <li>Open CrestManager from your home screen and sign in.</li>
          </ol>
        </DialogContent>
      </Dialog>
    </>
  );
}

/** Messages about the app itself, shown above every page. */
export function AppStatus() {
  const { user } = useAuth();
  const { online, installed, updateReady } = useAppState(), { failed, busy } = useFreshness();
  const [location] = useLocation();
  const [dismissed, setDismissed] = useState(() => localStorage.getItem(DISMISSED) === "1");

  useEffect(() => {
    if (user) syncPush().catch(() => undefined);
  }, [user?.id]);

  const dismiss = () => { localStorage.setItem(DISMISSED, "1"); setDismissed(true); };
  const row = "flex items-center gap-3 px-4 py-2 text-sm print:hidden";
  return (
    <>
      {!online && (
        <div role="status" className={`${row} sticky top-0 z-40 bg-amber-100 text-amber-950`}>
          <WifiOff className="h-4 w-4 shrink-0" />You're offline. What you see may be out of date, and changes won't be saved.
        </div>
      )}
      {online && user && failed && !busy && (
        <div role="status" className={`${row} sticky top-0 z-40 bg-amber-100 text-amber-950`}>
          <span className="flex-1">We couldn't refresh this page, so it may be out of date.</span><Button size="sm" variant="outline" onClick={() => void refresh()}><RefreshCw aria-hidden />Try again</Button>
        </div>
      )}
      {online && updateReady && (
        <div role="status" className={`${row} sticky top-0 z-40 justify-between bg-slate-900 text-white`}>
          A new version is ready.<Button size="sm" variant="secondary" onClick={() => window.location.reload()}>Update</Button>
        </div>
      )}
      {user && isPhone && !installed && !dismissed && location !== "/notifications" && (
        <div className={`${row} bg-white`}>
          <img src="/icons/icon-192.png" alt="" className="h-9 w-9" />
          <p className="flex-1 leading-tight">Use CrestManager as an app on this phone</p>
          <InstallButton />
          <button type="button" aria-label="Don't show this again" onClick={dismiss} className="-mr-3 grid h-11 w-11 shrink-0 place-items-center text-slate-500"><X className="h-4 w-4" /></button>
        </div>
      )}
    </>
  );
}

/** Install and phone-notification settings for the device being used. */
export function ThisDevice() {
  const { toast } = useToast();
  const { installed, canPrompt } = useAppState();
  const key = useQuery<{ publicKey: string | null }>({ queryKey: ["/api/push/key"] });
  const on = useQuery({ queryKey: ["push-is-on"], queryFn: pushIsOn });
  const change = useMutation({
    mutationFn: (turnOn: boolean) => (turnOn ? turnOnPush(key.data!.publicKey!) : turnOffPush()),
    onSuccess: (_result, turnOn) => toast({ title: turnOn ? "Notifications are on for this device" : "Notifications are off for this device" }),
    onError: (error: Error) => toast({ title: "Couldn't change notifications", description: error.message, variant: "destructive" }),
    onSettled: () => on.refetch(),
  });

  const showInstall = !installed && (canPrompt || isPhone);
  const showPush = !!key.data?.publicKey && (pushSupported || (isIos && !installed));
  if (!showInstall && !showPush) return null;
  return (
    <Card className="mb-4">
      <CardContent className="divide-y p-0 text-sm">
        {showInstall && (
          <div className="flex items-center gap-3 p-4">
            <Download className="h-5 w-5 shrink-0 text-primary" />
            <div className="flex-1"><p className="font-medium">Install CrestManager</p><p className="text-xs text-muted-foreground">Open it from your home screen, full screen.</p></div>
            <InstallButton />
          </div>
        )}
        {showPush && (
          <div className="flex items-center gap-3 p-4">
            <Bell className="h-5 w-5 shrink-0 text-primary" />
            <div className="flex-1">
              <label htmlFor="push" className="font-medium">Notifications on this device</label>
              <p className="text-xs text-muted-foreground">{pushSupported ? "Rent, payments, approvals and repairs. Names and amounts are not shown." : "Install the app first, then turn these on from inside it."}</p>
            </div>
            {pushSupported && <Switch id="push" checked={!!on.data} disabled={on.isLoading || change.isPending} onCheckedChange={(value) => change.mutate(value)} />}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
