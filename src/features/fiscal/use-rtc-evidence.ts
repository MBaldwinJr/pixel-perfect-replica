import { useQuery } from "@tanstack/react-query";
import { fetchSupplierRtcEvidence } from "./rtc-evidence-service";
export function useSupplierRtcEvidence(
  companyId: string,
  period: string,
  issuer: string | null,
  page: number,
) {
  return useQuery({
    queryKey: ["fiscal", companyId, "rtc-supplier-evidence", period, issuer, page],
    queryFn: () => fetchSupplierRtcEvidence(companyId, period, issuer, page),
  });
}
