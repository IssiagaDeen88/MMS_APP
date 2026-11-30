import { formatGnf } from "@micka/shared";
import { useParams, useSearchParams } from "react-router";
import { A4Sheet, PrintLogo, PrintShell } from "@/components/print-kit";
import { Button } from "@/components/ui/button";
import { formatPhone } from "@/features/partners/config";
import { formatDateTime } from "@/lib/format";
import { useServiceOrder, type ServiceOrder } from "./api";
import { dateOnly } from "./service-bits";

/**
 * Bon de prestation (/impression-prestation/:id) : remis au client au dépôt, il porte le numéro
 * à présenter au retrait. Ticket 58 / 80 mm ou A4.
 */
export function ServicePrintPage() {
  const { id = "" } = useParams();
  const [params, setParams] = useSearchParams();
  const q = useServiceOrder(id);
  const format = params.get("format") === "a4" ? "a4" : "ticket";
  const width = params.get("largeur") === "58" ? 58 : 80;
  const set = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    next.set(key, value);
    next.set("auto", "0");
    setParams(next, { replace: true });
  };

  return (
    <PrintShell
      title={q.data ? `Prestation ${q.data.number}` : undefined}
      error={q.isError}
      page={format === "a4" ? "a4" : width}
      autoPrint={params.get("auto") !== "0"}
      toolbar={
        <>
          <Button variant={format === "ticket" ? "default" : "outline"} size="sm" onClick={() => set("format", "ticket")}>
            Ticket
          </Button>
          <Button variant={format === "a4" ? "default" : "outline"} size="sm" onClick={() => set("format", "a4")}>
            A4
          </Button>
          {format === "ticket" &&
            [58, 80].map((w) => (
              <Button key={w} variant={width === w ? "secondary" : "ghost"} size="sm" onClick={() => set("largeur", String(w))}>
                {w} mm
              </Button>
            ))}
        </>
      }
    >
      {q.data && (format === "a4" ? <A4 o={q.data} /> : <Ticket o={q.data} width={width} />)}
    </PrintShell>
  );
}

function Ticket({ o, width }: { o: ServiceOrder; width: number }) {
  const rule = <div className="my-1.5 border-t border-dashed border-black" />;
  return (
    <div className="bg-white p-2 font-mono text-[11px] leading-snug text-black shadow print:shadow-none" style={{ width: `${width - 4}mm` }}>
      <div className="text-center">
        <PrintLogo url={o.company.logoUrl} variant="ticket" />
        <p className="text-[13px] font-bold">{o.company.name}</p>
        {o.company.address && <p>{o.company.address}</p>}
        {o.company.phone && <p>Tél. {o.company.phone}</p>}
      </div>
      {rule}
      <p className="text-center text-[13px] font-bold">BON DE PRESTATION</p>
      <p className="text-center text-[15px] font-bold">{o.number}</p>
      <p>Déposé le {formatDateTime(o.createdAt)}</p>
      {o.customer && <p>Client : {o.customer.name}</p>}
      {o.customer?.phone && <p>Tél. {formatPhone(o.customer.phone)}</p>}
      {rule}
      <p className="font-bold">{o.service.name}</p>
      {o.description && <p className="whitespace-pre-line">{o.description}</p>}
      {o.dueAt && <p>Prévu pour le {dateOnly(o.dueAt)}</p>}
      {rule}
      <Row label="Total" value={formatGnf(o.total)} bold />
      <Row label="Déjà payé" value={formatGnf(o.paidAmount)} />
      {o.due > 0 && <Row label="Reste à payer" value={formatGnf(o.due)} bold />}
      {rule}
      <p className="text-center">Présentez ce bon au retrait.</p>
      <p className="text-center">{o.company.receiptFooter || "Merci de votre confiance !"}</p>
    </div>
  );
}

function Row({ label, value, bold }: { label: string; value: string; bold?: boolean }) {
  return (
    <div className={`flex justify-between gap-2 ${bold ? "font-bold" : ""}`}>
      <span>{label}</span>
      <span>{value}</span>
    </div>
  );
}

function A4({ o }: { o: ServiceOrder }) {
  const c = o.company;
  return (
    <A4Sheet>
      <div className="flex items-start justify-between gap-6">
        <div>
          <PrintLogo url={c.logoUrl} variant="a4" />
          <p className="text-base font-bold">{c.legalName || c.name}</p>
          {c.address && <p>{c.address}</p>}
          {c.phone && <p>Tél. {c.phone}</p>}
          {(c.nif || c.rccm) && <p>{[c.nif && `NIF ${c.nif}`, c.rccm && `RCCM ${c.rccm}`].filter(Boolean).join(" · ")}</p>}
        </div>
        <div className="text-right">
          <p className="text-2xl font-bold tracking-wide uppercase">Bon de prestation</p>
          <p className="mt-1 text-sm font-semibold">{o.number}</p>
          <p>Déposé le {formatDateTime(o.createdAt)}</p>
          {o.dueAt && <p>Prévu pour le {dateOnly(o.dueAt)}</p>}
        </div>
      </div>
      <div className="mt-8 w-1/2 rounded border border-gray-300 p-3">
        <p className="text-[10px] font-semibold text-gray-500 uppercase">Client</p>
        {o.customer ? (
          <>
            <p className="font-semibold">{o.customer.name}</p>
            {o.customer.phone && <p>Tél. {formatPhone(o.customer.phone)}</p>}
            {o.customer.address && <p>{o.customer.address}</p>}
          </>
        ) : (
          <p>Client de passage</p>
        )}
      </div>
      <div className="mt-6 rounded border border-gray-300 p-3">
        <p className="font-semibold">{o.service.name}</p>
        {o.description && <p className="mt-1 whitespace-pre-line">{o.description}</p>}
        {o.assignedTo && <p className="mt-2 text-gray-600">Pris en charge par {o.assignedTo.fullName}</p>}
      </div>
      <div className="mt-6 ml-auto w-72 space-y-1">
        <Row label="Prix" value={formatGnf(o.price)} />
        {o.discount > 0 && <Row label="Remise" value={`−${formatGnf(o.discount)}`} />}
        <Row label="Total" value={formatGnf(o.total)} bold />
        <Row label="Déjà payé" value={formatGnf(o.paidAmount)} />
        {o.due > 0 && <Row label="Reste à payer" value={formatGnf(o.due)} bold />}
      </div>
      <div className="mt-16 grid grid-cols-2 gap-10">
        <div>
          <p className="font-semibold">Signature du client</p>
          <div className="mt-14 border-t border-gray-400" />
        </div>
        <div>
          <p className="font-semibold">Pour {c.name}</p>
          <div className="mt-14 border-t border-gray-400" />
        </div>
      </div>
      {c.invoiceFooter && <p className="mt-10 border-t border-gray-300 pt-3 text-center text-[11px] whitespace-pre-line text-gray-600">{c.invoiceFooter}</p>}
    </A4Sheet>
  );
}
