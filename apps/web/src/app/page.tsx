"use client";
import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { useStore } from "@/lib/store";

export default function Home() {
  const { ready, session, user } = useStore();
  const router = useRouter();
  useEffect(() => {
    if (!ready) return;
    router.replace(!session || !user ? "/login" : user.isPlatformAdmin ? "/admin" : "/dashboard");
  }, [ready, session, user, router]);
  return null;
}
