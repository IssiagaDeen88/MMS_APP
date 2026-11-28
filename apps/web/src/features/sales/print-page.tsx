import { formatGnf } from "@micka/shared";
import { Loader2, Printer } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { useParams, useSearchParams } from "react-router";
import { Button } from "@/components/ui/button";
import { formatPhone } from "@/features/partners/config";
import { formatDateTime } from "@/lib/format";
import { allocationLabel, useQuote, useReceipt, useSale, useSaleReturn, type CompanyPrint, type QuoteDoc, type ReceiptDoc, type Sale, type SaleReturnDoc } from "./api";

const qty = (q: number) => q.toLocaleString("fr-FR", { maximumFractionDigits: 3 });
const n = (v: number) => formatGnf(v, { withCurrency: false });
const dateOnly = (v: string | null) => (v ? new Intl.DateTimeFormat("fr-FR", { dateStyle: "short" }).format(new Date(v)) : "—");

type Kind = "vente" | "avoir" | "recu" | "devis";
const TITLES: Record<Kind, string> = { vente: "Facture", avoir: "Avoir", recu: "Reçu", devis: "Devis" };

/**
 * Impression depuis le navigateur (aucun pilote particulier) : ticket 58 / 80 mm ou format A4.
 * /impression/vente/:id, /impression/avoir/:id, /impression/recu/:id, /impression/devis/:id
 * La page s'ouvre dans un nouvel onglet et lance l'impression dès qu'elle est prête.
 */
export function PrintPage() {
  const { kind = "vente", id = "" } = useParams();
  const k = (["vente", "avoir", "recu", "devis"].includes(kind) ? kind : "vente") as Kind;
  if (k === "avoir") return <ReturnPrint id={id} />;
  if (k === "recu") return <ReceiptPrint id={id} />;
  if (k === "devis") return <QuotePrint id={id} />;
  return <SalePrint id={id} />;
}

function SalePrint({ id }: { id: string }) {
  const q = useSale(id);
  return (
    <Shell kind="vente" number={q.data?.number} ready={!!q.data} error={q.isError}>
      {(format, width) => q.data && (format === "a4" ? <SaleA4 sale={q.data} /> : <SaleTicket sale={q.data} width={width} />)}
    </Shell>
  );
}
function ReturnPrint({ id }: { id: string }) {
  const q = useSaleReturn(id);
  return (
    <Shell kind="avoir" number={q.data?.number} ready={!!q.data} error={q.isError}>
      {(format, width) => q.data && (format === "a4" ? <ReturnA4 doc={q.data} /> : <ReturnTicket doc={q.data} width={width} />)}
    </Shell>
  );
}
function ReceiptPrint({ id }: { id: string }) {
  const q = useReceipt(id);
  return (
    <Shell kind="recu" number={q.data?.number} ready={!!q.data} error={q.isError}>
      {(format, width) => q.data && (format === "a4" ? <ReceiptA4 doc={q.data} /> : <ReceiptTicket doc={q.data} width={width} />)}
    </Shell>
  );
}
function QuotePrint({ id }: { id: string }) {
  const q = useQuote(id);
  return (
    <Shell kind="devis" number={q.data?.number} ready={!!q.data} error={q.isError} defaultFormat="a4">
      {(format, width) => q.data && (format === "a4" ? <QuoteA4 doc={q.data} /> : <QuoteTicket doc={q.data} width={width} />)}
    </Shell>
  );
}

// ---------------------------------------------------------------------------
// Cadre commun : barre d'outils (format, largeur), impression automatique
// ---------------------------------------------------------------------------

function Shell({
  kind,
  number,
  ready,
  error,
  defaultFormat = "ticket",
  children,
}: {
  kind: Kind;
  number: string | undefined;
  ready: boolean;
  error: boolean;
  defaultFormat?: "ticket" | "a4";
  children: (format: "ticket" | "a4", width: number) => ReactNode;
}) {
  const [params, setParams] = useSearchParams();
  const format = (params.get("format") as "ticket" | "a4" | null) ?? defaultFormat;
  const width = params.get("largeur") === "58" ? 58 : 80;
  const [printed, setPrinted] = useState(false);

  useEffect(() => {
    document.title = number ? `${TITLES[kind]} ${number}` : "Impression";
    if (!ready || printed || params.get("auto") === "0") return;
    setPrinted(true);
    // Laisse le temps au logo de se charger avant d'ouvrir la fenêtre d'impression.
    const timer = setTimeout(() => window.print(), 600);
    return () => clearTimeout(timer);
  }, [ready, printed, number, kind, params]);

  if (!ready) {
    return <div className="flex items-center justify-center gap-3 py-16 text-muted-foreground">{error ? "Document introuvable." : <Loader2 className="size-5 animate-spin" />}</div>;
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
          {TITLES[kind]} A4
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
      <div className="flex justify-center p-6 print:block print:p-0">{children(format, width)}</div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Briques communes
// ---------------------------------------------------------------------------

function TicketFrame({ width, company, children }: { width: number; company: CompanyPrint; children: ReactNode }) {
  return (
    <div className="bg-white p-2 font-mono text-[11px] leading-snug text-black shadow print:shadow-none" style={{ width: `${width - 4}mm` }}>
      <div className="text-center">
        {company.logoUrl && <img src={company.logoUrl} alt="" className="mx-auto mb-1 max-h-14 object-contain grayscale" />}
        <p className="text-[13px] font-bold">{company.name}</p>
        {company.address && <p>{company.address}</p>}
        {company.phone && <p>Tél. {company.phone}</p>}
        {company.nif && <p>NIF {company.nif}</p>}
      </div>
      <Rule />
      {children}
      <Rule />
      <p className="text-center">{company.receiptFooter || "Merci de votre visite !"}</p>
    </div>
  );
}

const Rule = () => <div className="my-1.5 border-t border-dashed border-black" />;
const Row = ({ label, value, bold }: { label: string; value: string; bold?: boolean }) => (
  <div className={`flex justify-between gap-2 ${bold ? "text-[13px] font-bold" : ""}`}>
    <span>{label}</span>
    <span className="text-right">{value}</span>
  </div>
);

function A4Frame({ company, title, number, meta, party, children }: { company: CompanyPrint; title: string; number: string; meta: ReactNode; party: ReactNode; children: ReactNode }) {
  return (
    <div className="min-h-[297mm] w-[210mm] bg-white p-[14mm] text-[12px] text-black shadow print:min-h-0 print:w-auto print:p-0 print:shadow-none">
      <div className="flex items-start justify-between gap-6">
        <div>
          {company.logoUrl && <img src={company.logoUrl} alt="" className="mb-2 max-h-20 max-w-48 object-contain" />}
          <p className="text-base font-bold">{company.legalName || company.name}</p>
          {company.address && <p>{company.address}</p>}
          {company.phone && <p>Tél. {company.phone}</p>}
          {company.email && <p>{company.email}</p>}
          {(company.nif || company.rccm) && <p>{[company.nif && `NIF ${company.nif}`, company.rccm && `RCCM ${company.rccm}`].filter(Boolean).join(" · ")}</p>}
        </div>
        <div className="text-right">
          <p className="text-2xl font-bold tracking-wide uppercase">{title}</p>
          <p className="mt-1 text-sm font-semibold">{number}</p>
          {meta}
        </div>
      </div>
      <div className="mt-8 w-1/2 rounded border border-gray-300 p-3">
        <p className="text-[10px] font-semibold text-gray-500 uppercase">Client</p>
        {party}
      </div>
      {children}
      {company.invoiceFooter && <p className="mt-10 border-t border-gray-300 pt-3 text-center text-[11px] whitespace-pre-line text-gray-600">{company.invoiceFooter}</p>}
    </div>
  );
}

function Party({ customer }: { customer: { name: string; phone: string | null; address: string | null } | null }) {
  if (!customer) return <p>Client comptoir</p>;
  return (
    <>
      <p className="font-semibold">{customer.name}</p>
      {customer.phone && <p>Tél. {formatPhone(customer.phone)}</p>}
      {customer.address && <p>{customer.address}</p>}
    </>
  );
}

function ItemsTable({
  items,
  showDiscount = true,
}: {
  items: { id: string; description: string; reference: string | null; unit: string | null; quantity: number; unitPrice?: number; discountAmount?: number; amount: number; note?: string }[];
  showDiscount?: boolean;
}) {
  const hasPrice = items.some((i) => i.unitPrice !== undefined);
  return (
    <table className="mt-6 w-full border-collapse">
      <thead>
        <tr className="border-b-2 border-black text-left">
          <th className="py-2">Désignation</th>
          <th className="py-2 text-right">Qté</th>
          {hasPrice && <th className="py-2 text-right">Prix unitaire</th>}
          {showDiscount && hasPrice && <th className="py-2 text-right">Remise</th>}
          <th className="py-2 text-right">Montant</th>
        </tr>
      </thead>
      <tbody>
        {items.map((i) => (
          <tr key={i.id} className="border-b border-gray-200">
            <td className="py-1.5">
              {i.description}
              {i.reference && <span className="ml-1 text-gray-500">({i.reference})</span>}
              {i.note && <span className="block text-[11px] text-gray-500">{i.note}</span>}
            </td>
            <td className="py-1.5 text-right">
              {qty(i.quantity)} {i.unit}
            </td>
            {hasPrice && <td className="py-1.5 text-right">{i.unitPrice !== undefined ? formatGnf(i.unitPrice) : ""}</td>}
            {showDiscount && hasPrice && <td className="py-1.5 text-right">{i.discountAmount ? `−${formatGnf(i.discountAmount)}` : ""}</td>}
            <td className="py-1.5 text-right font-medium">{formatGnf(i.amount)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

const Totals = ({ children }: { children: ReactNode }) => <div className="mt-4 ml-auto w-72 space-y-1">{children}</div>;
const TotalRow = ({ label, value, strong }: { label: string; value: string; strong?: boolean }) => (
  <div className={strong ? "flex justify-between border-t-2 border-black pt-1 text-sm font-bold" : "flex justify-between"}>
    <span>{label}</span>
    <span>{value}</span>
  </div>
);

// ---------------------------------------------------------------------------
// Facture
// ---------------------------------------------------------------------------

function SaleTicket({ sale: s, width }: { sale: Sale; width: number }) {
  const payments = s.payments.filter((p) => !p.cancelled && p.type === "sale");
  return (
    <TicketFrame width={width} company={s.company}>
      {s.status === "CANCELLED" && <p className="text-center font-bold">*** VENTE ANNULÉE ***</p>}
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
              {qty(i.quantity)} × {n(i.unitPrice)}
            </span>
            <span>{n(i.lineTotal)}</span>
          </div>
          {i.discountAmount > 0 && <p className="text-right">dont remise −{n(i.discountAmount)}</p>}
        </div>
      ))}
      <Rule />
      {s.discountTotal > 0 && <Row label="Remises" value={`−${formatGnf(s.discountTotal)}`} />}
      <Row label="TOTAL" value={formatGnf(s.total)} bold />
      {s.company.vatEnabled && s.vatTotal > 0 && <Row label="dont TVA" value={formatGnf(s.vatTotal)} />}
      <Rule />
      {payments.map((p) => (
        <div key={p.id}>
          <Row label={p.method} value={formatGnf(p.tendered ?? p.amount)} />
          {p.reference && <p className="text-right">Réf. {p.reference}</p>}
        </div>
      ))}
      {s.change > 0 && <Row label="Rendu" value={formatGnf(s.change)} />}
      {s.due > 0 && <Row label="Reste dû (crédit)" value={formatGnf(s.due)} bold />}
    </TicketFrame>
  );
}

function SaleA4({ sale: s }: { sale: Sale }) {
  const payments = s.payments.filter((p) => !p.cancelled && p.amount > 0);
  return (
    <A4Frame
      company={s.company}
      title={s.status === "CANCELLED" ? "Facture annulée" : "Facture"}
      number={s.number}
      meta={
        <>
          <p>Date : {formatDateTime(s.createdAt)}</p>
          <p>Vendeur : {s.seller.fullName}</p>
        </>
      }
      party={<Party customer={s.customer} />}
    >
      <ItemsTable items={s.items.map((i) => ({ ...i, amount: i.lineTotal }))} />
      <Totals>
        <TotalRow label="Sous-total" value={formatGnf(s.subtotal)} />
        {s.discountTotal > 0 && <TotalRow label="Remises" value={`−${formatGnf(s.discountTotal)}`} />}
        <TotalRow label="Total TTC" value={formatGnf(s.total)} strong />
        {s.company.vatEnabled && s.vatTotal > 0 && <TotalRow label="dont TVA" value={formatGnf(s.vatTotal)} />}
        {s.returnedAmount > 0 && <TotalRow label="Avoirs (retours)" value={`−${formatGnf(s.returnedAmount)}`} />}
        <TotalRow label="Payé" value={formatGnf(s.paidAmount)} />
        {s.due > 0 && <TotalRow label="Reste à payer" value={formatGnf(s.due)} strong />}
      </Totals>
      {payments.length > 0 && (
        <p className="mt-4 text-gray-600">
          Règlement : {payments.map((p) => `${p.method} ${formatGnf(p.amount)}${p.receiptNumber ? ` (reçu ${p.receiptNumber})` : ""}${p.reference ? ` (réf. ${p.reference})` : ""}`).join(" · ")}
        </p>
      )}
    </A4Frame>
  );
}

// ---------------------------------------------------------------------------
// Avoir
// ---------------------------------------------------------------------------

function ReturnTicket({ doc: d, width }: { doc: SaleReturnDoc; width: number }) {
  return (
    <TicketFrame width={width} company={d.company}>
      <p className="font-bold">AVOIR {d.number}</p>
      <p>{formatDateTime(d.createdAt)}</p>
      <p>Sur la facture {d.sale.number}</p>
      {d.sale.customer && <p>Client : {d.sale.customer.name}</p>}
      <p>Motif : {d.reason}</p>
      <Rule />
      {d.items.map((i) => (
        <div key={i.id} className="mb-1">
          <p>{i.description}</p>
          <Row label={`${qty(i.quantity)} ${i.unit ?? ""} retourné(s)`} value={n(i.amount)} />
        </div>
      ))}
      <Rule />
      <Row label="TOTAL AVOIR" value={formatGnf(d.total)} bold />
      {d.creditAmount > 0 && <Row label="Déduit du reste dû" value={formatGnf(d.creditAmount)} />}
      {d.refunds.map((r, i) => (
        <Row key={i} label={`Remboursé (${r.method})`} value={formatGnf(r.amount)} />
      ))}
      <p className="mt-1">Par : {d.createdBy}</p>
    </TicketFrame>
  );
}

function ReturnA4({ doc: d }: { doc: SaleReturnDoc }) {
  return (
    <A4Frame
      company={d.company}
      title="Avoir"
      number={d.number}
      meta={
        <>
          <p>Date : {formatDateTime(d.createdAt)}</p>
          <p>Facture d'origine : {d.sale.number}</p>
        </>
      }
      party={<Party customer={d.sale.customer} />}
    >
      <p className="mt-6">Motif : {d.reason}</p>
      <ItemsTable
        showDiscount={false}
        items={d.items.map((i) => ({ ...i, note: i.restock ? undefined : "Non remis en stock (article abîmé)" }))}
      />
      <Totals>
        <TotalRow label="Total de l'avoir" value={formatGnf(d.total)} strong />
        {d.creditAmount > 0 && <TotalRow label="Déduit du reste dû" value={formatGnf(d.creditAmount)} />}
        {d.refunds.map((r, i) => (
          <TotalRow key={i} label={`Remboursé (${r.method}${r.reference ? `, réf. ${r.reference}` : ""})`} value={formatGnf(r.amount)} />
        ))}
      </Totals>
      <p className="mt-6 text-gray-600">Établi par {d.createdBy}.</p>
    </A4Frame>
  );
}

// ---------------------------------------------------------------------------
// Reçu de règlement
// ---------------------------------------------------------------------------

function ReceiptTicket({ doc: d, width }: { doc: ReceiptDoc; width: number }) {
  return (
    <TicketFrame width={width} company={d.company}>
      <p className="font-bold">REÇU {d.number}</p>
      <p>{formatDateTime(d.createdAt)}</p>
      {d.customer && <p>Client : {d.customer.name}</p>}
      <p>Caissier : {d.cashier}</p>
      <Rule />
      {d.allocations.map((a, i) => (
        <Row key={i} label={allocationLabel(a)} value={n(a.amount)} />
      ))}
      <Rule />
      <Row label="MONTANT RÉGLÉ" value={formatGnf(d.amount)} bold />
      <Row label={d.method} value={formatGnf(d.tendered ?? d.amount)} />
      {d.reference && <p className="text-right">Réf. {d.reference}</p>}
      {d.change > 0 && <Row label="Rendu" value={formatGnf(d.change)} />}
      {d.balanceAfter !== null && <Row label="Reste dû" value={formatGnf(d.balanceAfter)} bold />}
    </TicketFrame>
  );
}

function ReceiptA4({ doc: d }: { doc: ReceiptDoc }) {
  return (
    <A4Frame
      company={d.company}
      title="Reçu"
      number={d.number}
      meta={
        <>
          <p>Date : {formatDateTime(d.createdAt)}</p>
          <p>Caissier : {d.cashier}</p>
        </>
      }
      party={<Party customer={d.customer} />}
    >
      <p className="mt-6">
        Reçu la somme de <strong>{formatGnf(d.amount)}</strong> par {d.method}
        {d.reference && ` (réf. ${d.reference})`}, en règlement de :
      </p>
      <table className="mt-4 w-full border-collapse">
        <thead>
          <tr className="border-b-2 border-black text-left">
            <th className="py-2">Document</th>
            <th className="py-2">Date</th>
            <th className="py-2 text-right">Montant réglé</th>
          </tr>
        </thead>
        <tbody>
          {d.allocations.map((a, i) => (
            <tr key={i} className="border-b border-gray-200">
              <td className="py-1.5">
                {allocationLabel(a)}
                {a.label && <span className="text-gray-600"> · {a.label}</span>}
              </td>
              <td className="py-1.5">{dateOnly(a.date)}</td>
              <td className="py-1.5 text-right">{formatGnf(a.amount)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <Totals>
        <TotalRow label="Total réglé" value={formatGnf(d.amount)} strong />
        {d.balanceAfter !== null && <TotalRow label="Reste dû après ce règlement" value={formatGnf(d.balanceAfter)} />}
      </Totals>
    </A4Frame>
  );
}

// ---------------------------------------------------------------------------
// Devis / proforma
// ---------------------------------------------------------------------------

function QuoteTicket({ doc: d, width }: { doc: QuoteDoc; width: number }) {
  return (
    <TicketFrame width={width} company={d.company}>
      <p className="font-bold">DEVIS {d.number}</p>
      <p>{formatDateTime(d.createdAt)}</p>
      <p>Valable jusqu'au {dateOnly(d.validUntil)}</p>
      {d.customer && <p>Client : {d.customer.name}</p>}
      <Rule />
      {d.items.map((i) => (
        <div key={i.id} className="mb-1">
          <p>{i.description}</p>
          <Row label={`${qty(i.quantity)} × ${n(i.unitPrice)}`} value={n(i.lineTotal)} />
        </div>
      ))}
      <Rule />
      <Row label="TOTAL" value={formatGnf(d.total)} bold />
    </TicketFrame>
  );
}

function QuoteA4({ doc: d }: { doc: QuoteDoc }) {
  return (
    <A4Frame
      company={d.company}
      title="Devis / Proforma"
      number={d.number}
      meta={
        <>
          <p>Date : {formatDateTime(d.createdAt)}</p>
          <p>Valable jusqu'au : {dateOnly(d.validUntil)}</p>
          <p>Établi par : {d.createdBy}</p>
        </>
      }
      party={<Party customer={d.customer} />}
    >
      <ItemsTable items={d.items.map((i) => ({ ...i, amount: i.lineTotal }))} />
      <Totals>
        <TotalRow label="Sous-total" value={formatGnf(d.subtotal)} />
        {d.discountTotal > 0 && <TotalRow label="Remises" value={`−${formatGnf(d.discountTotal)}`} />}
        <TotalRow label="Total TTC" value={formatGnf(d.total)} strong />
        {d.company.vatEnabled && d.vatTotal > 0 && <TotalRow label="dont TVA" value={formatGnf(d.vatTotal)} />}
      </Totals>
      {d.note && <p className="mt-6">{d.note}</p>}
      <p className="mt-4 text-gray-600">Ce devis n'est pas une facture. Les prix sont garantis jusqu'à la date de validité, sous réserve de disponibilité du stock.</p>
    </A4Frame>
  );
}
