"use client";

import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { publicEnv } from "@/shared/config/env";

type HealthState =
  | { status: "loading" }
  | { status: "ok"; timestamp: string }
  | { status: "error"; message?: string };

interface HealthResponse {
  status: string;
  timestamp: string;
}

export function ApiHealthStatus() {
  const t = useTranslations("Home.health");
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
        setHealth({
          status: "error",
          message: error instanceof Error ? error.message : undefined,
        });
      });

    return () => {
      controller.abort();
    };
  }, []);

  if (health.status === "loading") {
    return <span className="font-mono text-fg-muted">{t("checking")}</span>;
  }

  if (health.status === "error") {
    return (
      <span className="font-mono text-status-error">
        {t("error", { message: health.message ?? t("connectionFailed") })}
      </span>
    );
  }

  return (
    <span className="font-mono text-status-success">
      {t("ok", { timestamp: health.timestamp })}
    </span>
  );
}
