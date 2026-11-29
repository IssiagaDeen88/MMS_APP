import type { ReportData, ReportKey } from "@micka/shared";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api-client";

/** Aperçu d'un rapport : le même contenu que le PDF et l'Excel. */
export const useReport = (key: ReportKey, query: string) =>
  useQuery({
    queryKey: ["reports", key, query],
    queryFn: ({ signal }) => api.request<ReportData>(`/reports/${key}${query ? `?${query}` : ""}`, { signal }),
    placeholderData: keepPreviousData,
  });
