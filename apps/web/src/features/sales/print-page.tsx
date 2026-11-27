import { formatGnf } from "@micka/shared";
import { Loader2, Printer } from "lucide-react";
import { useEffect, useState } from "react";
import { useParams, useSearchParams } from "react-router";
import { Button } from "@/components/ui/button";
import { formatDateTime } from "@/lib/format";
import { formatPhone } from "@/features/partners/config";
import { useSale, type Sale } from "./api";

const qty = (q: number) => q.toLocaleString("fr-FR", { maximumFractionDigits: 3 });

/**
 * Impression d'une vente, depuis le navigateur (aucun pilote particulier) :
 * - ticket de caisse 58 ou 80 mm (imprimante thermique) ;
 * - facture A4.
 * La page s'ouvre dans un nouvel onglet et lance l'impression dès qu'elle est prête.
 */
export function SalePrintPage() {
  const { id = "" } = useParams();
  const [params, setParams] = useSearchParams();
  const format = params.get("format") === "a4" ? "a4" : "ticket";
  const width = params.get("largeur") === "58" ? 58 : 80;
  const sale = useSale(id);
  const [printed, setPrinted] = useState(false);

  useEffect(() => {
    document.title = sale.data ? `${format === "a4" ? "Facture" : "Ticket"} ${sale.data.number}` : "Impression";
    if (!sale.data || printed || params.get("auto") === "0") return;
    setPrinted(true);
    // Laisse le temps au logo de se charger avant d'ouvrir la fenêtre d'impression.
    const timer = setTimeout(() => window.print(), 600);
    return () => clearTimeout(timer);
  }, [sale.data, printed, format, params]);

  if (!sale.data) {
    return (
      <div className="flex items-center justify-center gap-3 py-16 text-muted-foreground">
        {sale.isError ? "Vente introuvable." : <Loader2 className="size-5 animate-spin" />}
      </div>
    );
  }

  const setParam = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    next.set(key, value);
    next.set("auto", "0");
    setParams(next, { replace: true });
  };

  return (
    <div className="min-h-screen bg-muted/40 print:bg-white">
      <style>{format === "a4" ? "@page { size: A4; margin: 14mm; }" : `@page { size: ${width}mm auto; margin: 2mm; }`}</style>
      <div className="flex flex-wrap items-center justify-center gap-2 border-b bg-card p-3 print:hidden">
        <Button variant={format === "ticket" ? "default" : "outline"} size="sm" onClick={() => setParam("format", "ticket")}>
          Ticket
        </Button>
        <Button variant={format === "a4" ? "default" : "outline"} size="sm" onClick={() => setParam("format", "a4")}>
          Facture A4
        </Button>
        {format === "ticket" && (
          <>
            <span className="mx-2 h-5 w-px bg-border" />
            {[58, 80].map((w) => (
              <Button key={w} variant={width === w ? "secondary" : "ghost"} size="sm" onClick={() => setParam("largeur", String(w))}>
                {w} mm
              </Button>
            ))}
          </>
        )}
        <span className="mx-2 h-5 w-px bg-border" />
        <Button size="sm" onClick={() => window.print()}>
          <Printer />
          Imprimer
        </Button>
      </div>
      <div className="flex justify-center p-6 print:block print:p-0">
        {format === "a4" ? <Invoice sale={sale.data} /> : <Ticket sale={sale.data} width={width} />}
      </div>
    </div>
  );
}

function Ticket({ sale: s, width }: { sale: Sale; width: number }) {
  const c = s.company;
  return (
    <div className="bg-white p-2 font-mono text-[11px] leading-snug text-black shadow print:shadow-none" style={{ width: `${width - 4}mm` }}>
      <div className="text-center">
        {c.logoUrl && <img src={c.logoUrl} alt="" className="mx-auto mb-1 max-h-14 object-contain grayscale" />}
        <p className="text-[13px] font-bold">{c.name}</p>
        {c.address && <p>{c.address}</p>}
        {c.phone && <p>Tél. {c.phone}</p>}
        {c.nif && <p>NIF {c.nif}</p>}
      </div>
      <Rule />
      <p>Facture {s.number}</p>
      <p>{formatDateTime(s.createdAt)}</p>
      <p>
        Caissier : {s.seller.fullName}
        {s.cashRegister && ` · ${s.cashRegister}`}
      </p>
      {s.customer && <p>Client : {s.customer.name}</p>}
      <Rule />
      {s.items.map((i) => (
        <div key={i.id} className="mb-1">
          <p>{i.description}</p>
          <div className="flex justify-between">
            <span>
              {qty(i.quantity)} × {formatGnf(i.unitPrice, { withCurrency: false })}
            </span>
            <span>{formatGnf(i.lineTotal, { withCurrency: false })}</span>
          </div>
          {i.discountAmount > 0 && <p className="text-right">dont remise −{formatGnf(i.discountAmount, { withCurrency: false })}</p>}
        </div>
      ))}
      <Rule />
      {s.discountTotal > 0 && <Row label="Remises" value={`−${formatGnf(s.discountTotal)}`} />}
      <Row label="TOTAL" value={formatGnf(s.total)} bold />
      {c.vatEnabled && s.vatTotal > 0 && <Row label="dont TVA" value={formatGnf(s.vatTotal)} />}
      <Rule />
      {s.payments.map((p) => (
        <div key={p.id}>
          <Row label={p.method} value={formatGnf(p.tendered ?? p.amount)} />
          {p.reference && <p className="text-right">Réf. {p.reference}</p>}
        </div>
      ))}
      {s.change > 0 && <Row label="Rendu" value={formatGnf(s.change)} />}
      {s.due > 0 && <Row label="Reste dû (crédit)" value={formatGnf(s.due)} bold />}
      <Rule />
      <p className="text-center">{c.receiptFooter || "Merci de votre visite !"}</p>
    </div>
  );
}

const Rule = () => <div className="my-1.5 border-t border-dashed border-black" />;
const Row = ({ label, value, bold }: { label: string; value: string; bold?: boolean }) => (
  <div className={`flex justify-between ${bold ? "text-[13px] font-bold" : ""}`}>
    <span>{label}</span>
    <span>{value}</span>
  </div>
);

function Invoice({ sale: s }: { sale: Sale }) {
  const c = s.company;
  return (
    <div className="w-[210mm] min-h-[297mm] bg-white p-[14mm] text-[12px] text-black shadow print:min-h-0 print:w-auto print:p-0 print:shadow-none">
      <div className="flex items-start justify-between gap-6">
        <div>
          {c.logoUrl && <img src={c.logoUrl} alt="" className="mb-2 max-h-20 max-w-48 object-contain" />}
          <p className="text-base font-bold">{c.legalName || c.name}</p>
          {c.address && <p>{c.address}</p>}
          {c.phone && <p>Tél. {c.phone}</p>}
          {c.email && <p>{c.email}</p>}
          {(c.nif || c.rccm) && (
            <p>
              {c.nif && `NIF ${c.nif}`}
              {c.nif && c.rccm && " · "}
              {c.rccm && `RCCM ${c.rccm}`}
            </p>
          )}
        </div>
        <div className="text-right">
          <p className="text-2xl font-bold tracking-wide">FACTURE</p>
          <p className="mt-1 text-sm font-semibold">{s.number}</p>
          <p>Date : {formatDateTime(s.createdAt)}</p>
          <p>Vendeur : {s.seller.fullName}</p>
        </div>
      </div>

      <div className="mt-8 w-1/2 rounded border border-gray-300 p-3">
        <p className="text-[10px] font-semibold text-gray-500 uppercase">Client</p>
        {s.customer ? (
          <>
            <p className="font-semibold">{s.customer.name}</p>
            {s.customer.phone && <p>Tél. {formatPhone(s.customer.phone)}</p>}
            {s.customer.address && <p>{s.customer.address}</p>}
          </>
        ) : (
          <p>Client comptoir</p>
        )}
      </div>

      <table className="mt-6 w-full border-collapse">
        <thead>
          <tr className="border-b-2 border-black text-left">
            <th className="py-2">Désignation</th>
            <th className="py-2 text-right">Qté</th>
            <th className="py-2 text-right">Prix unitaire</th>
            <th className="py-2 text-right">Remise</th>
            <th className="py-2 text-right">Montant</th>
          </tr>
        </thead>
        <tbody>
          {s.items.map((i) => (
            <tr key={i.id} className="border-b border-gray-200">
              <td className="py-1.5">
                {i.description}
                {i.reference && <span className="ml-1 text-gray-500">({i.reference})</span>}
              </td>
              <td className="py-1.5 text-right">
                {qty(i.quantity)} {i.unit}
              </td>
              <td className="py-1.5 text-right">{formatGnf(i.unitPrice)}</td>
              <td className="py-1.5 text-right">{i.discountAmount > 0 ? `−${formatGnf(i.discountAmount)}` : ""}</td>
              <td className="py-1.5 text-right font-medium">{formatGnf(i.lineTotal)}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <div className="mt-4 ml-auto w-72 space-y-1">
        <InvoiceRow label="Sous-total" value={formatGnf(s.subtotal)} />
        {s.discountTotal > 0 && <InvoiceRow label="Remises" value={`−${formatGnf(s.discountTotal)}`} />}
        <div className="flex justify-between border-t-2 border-black pt-1 text-sm font-bold">
          <span>Total TTC</span>
          <span>{formatGnf(s.total)}</span>
        </div>
        {c.vatEnabled && s.vatTotal > 0 && <InvoiceRow label="dont TVA" value={formatGnf(s.vatTotal)} />}
        <InvoiceRow label="Payé" value={formatGnf(s.paidAmount)} />
        {s.due > 0 && <InvoiceRow label="Reste à payer" value={formatGnf(s.due)} bold />}
      </div>

      {s.payments.length > 0 && (
        <p className="mt-4 text-gray-600">
          Règlement : {s.payments.map((p) => `${p.method} ${formatGnf(p.amount)}${p.reference ? ` (réf. ${p.reference})` : ""}`).join(" · ")}
        </p>
      )}
      {c.invoiceFooter && <p className="mt-10 border-t border-gray-300 pt-3 text-center text-[11px] whitespace-pre-line text-gray-600">{c.invoiceFooter}</p>}
    </div>
  );
}

const InvoiceRow = ({ label, value, bold }: { label: string; value: string; bold?: boolean }) => (
  <div className={`flex justify-between ${bold ? "font-bold" : ""}`}>
    <span>{label}</span>
    <span>{value}</span>
  </div>
);
