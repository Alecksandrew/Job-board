"use client";

import { useEffect, useState } from "react";
import { publicEnv } from "@/lib/env";

type HealthState =
  | { status: "loading" }
  | { status: "ok"; timestamp: string }
  | { status: "error"; message: string };

interface HealthResponse {
  status: string;
  timestamp: string;
}

export function ApiHealthStatus() {
  const [health, setHealth] = useState<HealthState>({ status: "loading" });

  useEffect(() => {
    const controller = new AbortController();
    const baseUrl = publicEnv.apiUrl.replace(/\/+$/, "");

    fetch(`${baseUrl}/api/health`, { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) {
          throw new Error(`HTTP ${response.status}`);
        }
        const data = (await response.json()) as HealthResponse;
        setHealth({ status: "ok", timestamp: data.timestamp });
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) {
          return;
        }
        const message = error instanceof Error ? error.message : "Erro ao conectar";
        setHealth({ status: "error", message });
      });

    return () => {
      controller.abort();
    };
  }, []);

  if (health.status === "loading") {
    return <span className="font-mono text-fg-muted">Verificando...</span>;
  }

  if (health.status === "error") {
    return <span className="font-mono text-status-error">Erro ({health.message})</span>;
  }

  return <span className="font-mono text-status-success">OK ({health.timestamp})</span>;
}
