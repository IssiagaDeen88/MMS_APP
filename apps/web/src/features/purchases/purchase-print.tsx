import { formatGnf } from "@micka/shared";
import { Loader2, Printer } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { useParams } from "react-router";
import { Button } from "@/components/ui/button";
import { formatPhone } from "@/features/partners/config";
import { useGoodsReceipt, usePurchaseOrder, type PurchaseCompany, type SupplierRef } from "./api";
import { dateOnly, qty } from "./purchase-bits";

const n = (v: number) => formatGnf(v, { withCurrency: false });

/**
 * Bons d'achat imprimés en A4 depuis le navigateur :
 * /impression-achat/commande/:id (à envoyer au fournisseur), /impression-achat/reception/:id (contrôle du magasin).
 */
export function PurchasePrintPage() {
  const { kind = "commande", id = "" } = useParams();
  return kind === "reception" ? <ReceiptPrint id={id} /> : <OrderPrint id={id} />;
}

function OrderPrint({ id }: { id: string }) {
  const q = usePurchaseOrder(id);
  const o = q.data;
  return (
    <Shell title={o ? `Bon de commande ${o.number}` : undefined} error={q.isError}>
      {o && (
        <Sheet company={o.company} title="Bon de commande" number={o.number} supplier={o.supplier} meta={[["Date", dateOnly(o.orderedAt ?? o.createdAt)], ["Livraison souhaitée", dateOnly(o.expectedAt)]]}>
          <Items
            rows={o.items.map((i) => ({ name: i.product.name, reference: i.product.reference, unit: i.product.unit, quantity: i.quantity, unitCost: i.unitCost, total: i.lineTotal }))}
            total={o.total}
            totalLabel="Total de la commande"
          />
          {o.status === "DRAFT" && <p className="mt-4 font-semibold text-red-700">BROUILLON : commande non encore validée.</p>}
          {o.status === "CANCELLED" && <p className="mt-4 font-semibold text-red-700">COMMANDE ANNULÉE.</p>}
          {o.note && <p className="mt-4 whitespace-pre-line">Note : {o.note}</p>}
          <Signatures left="Établi par" right="Visa du responsable" leftName={o.createdBy} />
        </Sheet>
      )}
    </Shell>
  );
}

function ReceiptPrint({ id }: { id: string }) {
  const q = useGoodsReceipt(id);
  const r = q.data;
  return (
    <Shell title={r ? `Bon de réception ${r.number}` : undefined} error={q.isError}>
      {r && (
        <Sheet
          company={r.company}
          title="Bon de réception"
          number={r.number}
          supplier={r.supplier}
          meta={[["Livré le", dateOnly(r.receivedAt)], ["Commande", r.purchaseOrder?.number ?? "Achat direct"]]}
        >
          <Items rows={r.items.map((i) => ({ name: i.product.name, reference: i.product.reference, unit: i.product.unit, quantity: i.quantity, unitCost: i.unitCost, total: i.lineTotal }))} total={r.total} totalLabel="Valeur reçue" />
          {r.returnedAmount > 0 && (
            <p className="mt-2 text-right">
              Retours au fournisseur : −{n(r.returnedAmount)} · Net : <strong>{formatGnf(r.netTotal)}</strong>
            </p>
          )}
          {r.note && <p className="mt-4 whitespace-pre-line">Note : {r.note}</p>}
          <Signatures left="Réceptionné par" right="Livreur" leftName={r.createdBy} />
        </Sheet>
      )}
    </Shell>
  );
}

function Shell({ title, error, children }: { title: string | undefined; error: boolean; children: ReactNode }) {
  const [printed, setPrinted] = useState(false);
  useEffect(() => {
    document.title = title ?? "Impression";
    if (!title || printed) return;
    setPrinted(true);
    const timer = setTimeout(() => window.print(), 600);
    return () => clearTimeout(timer);
  }, [title, printed]);
  if (!title) {
    return <div className="flex items-center justify-center gap-3 py-16 text-muted-foreground">{error ? "Document introuvable." : <Loader2 className="size-5 animate-spin" />}</div>;
  }
  return (
    <div className="min-h-screen bg-muted/40 print:bg-white">
      <style>{"@page { size: A4; margin: 14mm; }"}</style>
      <div className="flex justify-center border-b bg-card p-3 print:hidden">
        <Button size="sm" onClick={() => window.print()}>
          <Printer />
          Imprimer
        </Button>
      </div>
      <div className="flex justify-center p-6 print:block print:p-0">{children}</div>
    </div>
  );
}

function Sheet({
  company,
  title,
  number,
  supplier,
  meta,
  children,
}: {
  company: PurchaseCompany;
  title: string;
  number: string;
  supplier: SupplierRef;
  meta: [string, string][];
  children: ReactNode;
}) {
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
          {meta.map(([k, v]) => (
            <p key={k}>
              {k} : {v}
            </p>
          ))}
        </div>
      </div>
      <div className="mt-8 w-1/2 rounded border border-gray-300 p-3">
        <p className="text-[10px] font-semibold text-gray-500 uppercase">Fournisseur</p>
        <p className="font-semibold">{supplier.name}</p>
        {supplier.contactName && <p>À l'attention de {supplier.contactName}</p>}
        {supplier.phone && <p>Tél. {formatPhone(supplier.phone)}</p>}
        {supplier.address && <p>{supplier.address}</p>}
      </div>
      {children}
      {company.invoiceFooter && <p className="mt-10 border-t border-gray-300 pt-3 text-center text-[11px] whitespace-pre-line text-gray-600">{company.invoiceFooter}</p>}
    </div>
  );
}

function Items({ rows, total, totalLabel }: { rows: { name: string; reference: string; unit: string | null; quantity: number; unitCost: number; total: number }[]; total: number; totalLabel: string }) {
  return (
    <table className="mt-6 w-full border-collapse">
      <thead>
        <tr className="border-y border-gray-400 bg-gray-100 text-left">
          <th className="p-2">Référence</th>
          <th className="p-2">Désignation</th>
          <th className="p-2 text-right">Quantité</th>
          <th className="p-2 text-right">Coût unitaire</th>
          <th className="p-2 text-right">Montant (GNF)</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r, i) => (
          <tr key={i} className="border-b border-gray-200">
            <td className="p-2">{r.reference}</td>
            <td className="p-2">{r.name}</td>
            <td className="p-2 text-right whitespace-nowrap">
              {qty(r.quantity)} {r.unit}
            </td>
            <td className="p-2 text-right whitespace-nowrap">{n(r.unitCost)}</td>
            <td className="p-2 text-right whitespace-nowrap">{n(r.total)}</td>
          </tr>
        ))}
      </tbody>
      <tfoot>
        <tr className="border-t-2 border-gray-500 font-bold">
          <td colSpan={4} className="p-2 text-right">
            {totalLabel}
          </td>
          <td className="p-2 text-right whitespace-nowrap">{formatGnf(total)}</td>
        </tr>
      </tfoot>
    </table>
  );
}

function Signatures({ left, right, leftName }: { left: string; right: string; leftName: string }) {
  return (
    <div className="mt-16 grid grid-cols-2 gap-10">
      <div>
        <p className="font-semibold">{left}</p>
        <p className="text-gray-600">{leftName}</p>
        <div className="mt-12 border-t border-gray-400" />
      </div>
      <div>
        <p className="font-semibold">{right}</p>
        <div className="mt-16 border-t border-gray-400" />
      </div>
    </div>
  );
}
