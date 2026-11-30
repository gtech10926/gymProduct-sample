"use client";
import { ToastProvider } from "@/components/ui";
import { PlanProvider } from "@/lib/plan-context";
import { StoreProvider } from "@/lib/store";

export function Providers({ children }: { children: React.ReactNode }) {
  return (
    <StoreProvider>
      <PlanProvider>
        <ToastProvider>{children}</ToastProvider>
      </PlanProvider>
    </StoreProvider>
  );
}
