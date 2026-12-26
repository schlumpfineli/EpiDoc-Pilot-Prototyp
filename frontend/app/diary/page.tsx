"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { ProtectedRoute } from "@/components/auth/ProtectedRoute";

export default function DiaryHubPage() {
  const router = useRouter();

  useEffect(() => {
    router.replace("/diary/anfaelle");
  }, [router]);

  return (
    <ProtectedRoute>
      <div className="flex min-h-screen items-center justify-center">
        <div className="text-body text-foreground-600">Lädt...</div>
      </div>
    </ProtectedRoute>
  );
}
