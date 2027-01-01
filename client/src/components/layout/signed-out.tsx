import type { ReactNode } from "react";
import CowrisLogo from "@/assets/cowris-logo.jpg";

/** The page around signing in, joining and resetting a password. */
export const SignedOut = ({ title, children }: { title: string; children: ReactNode }) => (
  <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col justify-center px-4 py-8">
    <div className="mb-6 flex items-center gap-3"><img src={CowrisLogo} alt="" className="h-11 w-11 rounded-lg" /><div><p className="font-display text-lg font-semibold leading-tight">CrestManager</p><p className="text-sm text-muted-foreground">Properties, tenants, repairs and rent</p></div></div>
    <section className="rounded-xl border bg-card p-5 sm:p-6"><h1 className="mb-5 text-[22px] font-semibold leading-tight">{title}</h1>{children}</section>
  </main>
);
