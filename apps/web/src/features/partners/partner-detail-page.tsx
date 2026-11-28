import { formatGnf } from "@micka/shared";
import { AlertCircle, AlertTriangle, Archive, ArchiveRestore, ArrowLeft, ClipboardList, FileText, History, Loader2, Mail, MapPin, PackageCheck, Pencil, Phone, Plus, Printer, StickyNote, User, Wallet } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Link, useParams } from "react-router";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { Pagination } from "@/components/pagination";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useAuth } from "@/features/auth/auth-context";
import { ApiError } from "@/lib/api-client";
import { formatDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import { useBalanceEntries, usePartner, usePartnerMutations, type BalanceEntry, type Partner, type PartnerKind } from "./api";
import { formatPhone, PARTNER_CONFIG } from "./config";
import { CustomerPaymentDialog, printDocument } from "@/features/sales/sale-actions";
import { SupplierPaymentDialog } from "@/features/purchases/invoices-pages";
import { CustomerServicesCard } from "@/features/services/customer-services-card";
import { PartnerFormDialog } from "./partner-form-dialog";

export const CustomerDetailPage = () => <PartnerDetailPage kind="customer" />;
export const SupplierDetailPage = () => <PartnerDetailPage kind="supplier" />;

function PartnerDetailPage({ kind }: { kind: PartnerKind }) {
  const config = PARTNER_CONFIG[kind];
  const { id = "" } = useParams();
  const { hasPermission, hasModule } = useAuth();
  const partner = usePartner(kind, id);
  const { archive } = usePartnerMutations(kind);
  const [editing, setEditing] = useState(false);
  const [confirmArchive, setConfirmArchive] = useState(false);
  const [paying, setPaying] = useState(false);
  const [payingSupplier, setPayingSupplier] = useState(false);

  if (partner.isError) {
    return (
      <Alert variant="destructive">
        <AlertCircle />
        <span>{partner.error instanceof ApiError ? partner.error.message : `Impossible de charger ${config.the}.`}</span>
      </Alert>
    );
  }
  if (!partner.data) {
    return (
      <div className="flex items-center justify-center gap-3 py-16 text-muted-foreground">
        <Loader2 className="size-5 animate-spin" /> Chargement…
      </div>
    );
  }
  const p = partner.data;
  const archived = p.archivedAt !== null;

  async function toggleArchive() {
    try {
      await archive.mutateAsync({ id: p.id, archived: !archived });
      toast.success(archived ? "Fiche restaurée." : "Fiche archivée.");
      setConfirmArchive(false);
    } catch (err) {
      setConfirmArchive(false);
      toast.error(err instanceof ApiError ? err.message : "Une erreur inattendue est survenue.");
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex items-start gap-3">
          <Button asChild variant="ghost" size="icon" aria-label={`Retour aux ${config.many}`}>
            <Link to={config.basePath}>
              <ArrowLeft />
            </Link>
          </Button>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-2xl font-bold">{p.name}</h1>
              {archived && <Badge variant="muted">Archivé</Badge>}
              {p.overLimit && <Badge variant="destructive">Plafond dépassé</Badge>}
            </div>
            <p className="text-sm text-muted-foreground">
              {kind === "customer" ? "Client" : "Fournisseur"} depuis le {formatDateTime(p.createdAt).split(" ")[0]}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {kind === "customer" && p.balance > 0 && !archived && hasPermission("cash.collect") && (
            <Button onClick={() => setPaying(true)}>
              <Wallet />
              Encaisser un règlement
            </Button>
          )}
          {kind === "supplier" && p.balance > 0 && !archived && hasPermission("purchases.pay") && (
            <Button onClick={() => setPayingSupplier(true)}>
              <Wallet />
              Régler
            </Button>
          )}
          {hasPermission(config.perms.archive) && (
            <Button variant="outline" onClick={() => (archived ? void toggleArchive() : setConfirmArchive(true))} disabled={archive.isPending}>
              {archived ? <ArchiveRestore /> : <Archive />}
              {archived ? "Restaurer" : "Archiver"}
            </Button>
          )}
          {hasPermission(config.perms.update) && (
            <Button onClick={() => setEditing(true)}>
              <Pencil />
              Modifier
            </Button>
          )}
        </div>
      </div>

      <div className="grid gap-5 lg:grid-cols-[1fr_1.2fr]">
        <Card className="p-5">
          <h2 className="mb-4 font-semibold">Coordonnées</h2>
          <dl className="space-y-3 text-sm">
            {kind === "supplier" && <Info icon={<User />} label="Contact" value={p.contactName} />}
            <Info icon={<Phone />} label="Téléphone" value={p.phone ? <a href={`tel:${p.phone}`} className="text-primary hover:underline">{formatPhone(p.phone)}</a> : null} />
            <Info icon={<Mail />} label="E-mail" value={p.email ? <a href={`mailto:${p.email}`} className="text-primary hover:underline">{p.email}</a> : null} />
            <Info icon={<MapPin />} label="Adresse" value={p.address} />
            <Info icon={<StickyNote />} label="Notes" value={p.notes} multiline />
          </dl>
        </Card>
        <BalanceCard kind={kind} partner={p} />
      </div>

      {kind === "supplier" && hasModule("purchases") && <SupplierPurchasesCard supplier={p} archived={archived} />}
      {kind === "customer" && hasModule("services") && <CustomerServicesCard customer={p} archived={archived} />}

      <BalanceHistory kind={kind} id={p.id} />

      {editing && <PartnerFormDialog kind={kind} partner={p} onClose={() => setEditing(false)} />}
      {payingSupplier && <SupplierPaymentDialog preset={{ supplier: { id: p.id, name: p.name, balance: p.balance } }} onClose={() => setPayingSupplier(false)} />}
      {paying && <CustomerPaymentDialog customer={{ id: p.id, name: p.name, balance: p.balance }} onClose={() => setPaying(false)} />}
      <ConfirmDialog
        open={confirmArchive}
        onOpenChange={setConfirmArchive}
        title={`Archiver « ${p.name} » ?`}
        description={<p>La fiche n'apparaîtra plus dans les listes ni dans les recherches. Son historique est conservé et elle pourra être restaurée.</p>}
        confirmLabel="Archiver"
        destructive
        pending={archive.isPending}
        onConfirm={toggleArchive}
      />
    </div>
  );
}

/** Raccourcis vers les achats du fournisseur (module Achats). */
function SupplierPurchasesCard({ supplier: p, archived }: { supplier: Partner; archived: boolean }) {
  const { hasPermission } = useAuth();
  const q = `fournisseur=${p.id}`;
  const links = [
    { to: `/achats?${q}`, label: "Commandes", icon: <ClipboardList /> },
    { to: `/achats/receptions?${q}`, label: "Réceptions", icon: <PackageCheck /> },
    { to: `/achats/factures?${q}`, label: "Factures", icon: <FileText /> },
    { to: `/achats/reglements?${q}`, label: "Règlements", icon: <Wallet /> },
  ];
  return (
    <Card className="flex flex-col gap-3 p-5 sm:flex-row sm:items-center sm:justify-between">
      <div>
        <h2 className="font-semibold">Achats</h2>
        <p className="text-sm text-muted-foreground">Historique des approvisionnements auprès de ce fournisseur.</p>
      </div>
      <div className="flex flex-wrap gap-2">
        {links.map((l) => (
          <Button key={l.to} asChild variant="outline" size="sm">
            <Link to={l.to}>
              {l.icon}
              {l.label}
            </Link>
          </Button>
        ))}
        {!archived && hasPermission("purchases.create") && (
          <Button asChild size="sm">
            <Link to={`/achats/commandes/nouvelle?fournisseur=${p.id}&nom=${encodeURIComponent(p.name)}`}>
              <Plus />
              Nouvelle commande
            </Link>
          </Button>
        )}
      </div>
    </Card>
  );
}

function Info({ icon, label, value, multiline }: { icon: ReactNode; label: string; value: ReactNode; multiline?: boolean }) {
  return (
    <div className="flex gap-3">
      <span className="mt-0.5 text-muted-foreground [&_svg]:size-4">{icon}</span>
      <div className="min-w-0">
        <dt className="text-xs text-muted-foreground">{label}</dt>
        <dd className={cn("break-words", multiline && "whitespace-pre-line", !value && "text-muted-foreground")}>{value || "—"}</dd>
      </div>
    </div>
  );
}

function BalanceCard({ kind, partner: p }: { kind: PartnerKind; partner: Partner }) {
  const usage = kind === "customer" && p.creditLimit ? Math.min(100, Math.max(0, (p.balance / p.creditLimit) * 100)) : 0;
  return (
    <Card className="p-5">
      <h2 className="mb-4 flex items-center gap-2 font-semibold">
        <Wallet className="size-4 text-primary" />
        Solde
      </h2>
      <p className="text-xs text-muted-foreground">{kind === "customer" ? "Le client doit" : "Nous lui devons"}</p>
      <p className={cn("text-3xl font-bold", p.balance < 0 && "text-success")}>{formatGnf(Math.max(p.balance, 0))}</p>
      {p.balance < 0 && <p className="text-sm text-success">Avoir de {formatGnf(-p.balance)} en faveur {kind === "customer" ? "du client" : "de l'entreprise"}.</p>}

      {kind === "customer" ? (
        <div className="mt-4 space-y-3 text-sm">
          {p.creditLimit ? (
            <>
              <div className="h-2 overflow-hidden rounded-full bg-muted">
                <div className={cn("h-full rounded-full", p.overLimit ? "bg-destructive" : usage > 80 ? "bg-warning" : "bg-primary")} style={{ width: `${usage}%` }} />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <p className="text-xs text-muted-foreground">Plafond de crédit</p>
                  <p className="font-medium">{formatGnf(p.creditLimit)}</p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">Crédit disponible</p>
                  <p className={cn("font-medium", p.availableCredit === 0 && "text-destructive")}>{formatGnf(p.availableCredit ?? 0)}</p>
                </div>
              </div>
            </>
          ) : (
            <p className="text-muted-foreground">Pas de vente à crédit pour ce client (plafond à 0).</p>
          )}
          {p.overLimit && (
            <Alert variant="destructive">
              <AlertTriangle />
              <span>La créance dépasse le plafond autorisé : aucune nouvelle vente à crédit tant qu'elle n'est pas réduite.</span>
            </Alert>
          )}
        </div>
      ) : (
        <div className="mt-4 text-sm">
          <p className="text-xs text-muted-foreground">Conditions de paiement</p>
          <p className={cn(!p.paymentTerms && "text-muted-foreground")}>{p.paymentTerms || "Non précisées"}</p>
        </div>
      )}
      <p className="mt-4 text-xs text-muted-foreground">
        {kind === "customer"
          ? "Les ventes à crédit et les règlements mettront ce solde à jour automatiquement (module Ventes & caisse)."
          : "Les factures, retours et règlements fournisseurs (module Achats) mettent ce solde à jour automatiquement."}
      </p>
    </Card>
  );
}

function BalanceHistory({ kind, id }: { kind: PartnerKind; id: string }) {
  const [page, setPage] = useState(1);
  const entries = useBalanceEntries(kind, id, page);
  return (
    <Card className="overflow-hidden">
      <div className="flex items-center gap-2 border-b px-5 py-4">
        <History className="size-4 text-primary" />
        <h2 className="font-semibold">Historique du solde</h2>
      </div>
      {!entries.data ? (
        <div className="flex items-center justify-center gap-3 py-10 text-muted-foreground">
          <Loader2 className="size-5 animate-spin" /> Chargement…
        </div>
      ) : entries.data.items.length === 0 ? (
        <p className="p-8 text-center text-sm text-muted-foreground">Aucune opération pour l'instant : le solde est à zéro depuis la création de la fiche.</p>
      ) : (
        <>
          <div className="hidden md:block">
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead>Date</TableHead>
                  <TableHead>Opération</TableHead>
                  <TableHead>Motif</TableHead>
                  <TableHead className="text-right">Montant</TableHead>
                  <TableHead className="text-right">Solde après</TableHead>
                  <TableHead>Par</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {entries.data.items.map((e) => (
                  <TableRow key={e.id}>
                    <TableCell className="whitespace-nowrap text-muted-foreground">{formatDateTime(e.createdAt)}</TableCell>
                    <TableCell className="font-medium">{e.typeLabel}</TableCell>
                    <TableCell className="text-muted-foreground">
                      <EntrySource entry={e} />
                    </TableCell>
                    <TableCell className={cn("text-right whitespace-nowrap font-medium", e.amount < 0 && "text-success")}>
                      {e.amount > 0 ? "+" : ""}
                      {formatGnf(e.amount)}
                    </TableCell>
                    <TableCell className="text-right whitespace-nowrap">{formatGnf(e.balanceAfter)}</TableCell>
                    <TableCell className="text-muted-foreground">{e.createdBy.fullName}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          <ul className="divide-y md:hidden">
            {entries.data.items.map((e) => (
              <li key={e.id} className="flex items-start justify-between gap-3 p-4 text-sm">
                <div>
                  <p className="font-medium">{e.typeLabel}</p>
                  <p className="text-xs text-muted-foreground">
                    {formatDateTime(e.createdAt)} · {e.createdBy.fullName}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    <EntrySource entry={e} />
                  </p>
                </div>
                <div className="text-right">
                  <p className={cn("font-semibold whitespace-nowrap", e.amount < 0 && "text-success")}>
                    {e.amount > 0 ? "+" : ""}
                    {formatGnf(e.amount)}
                  </p>
                  <p className="text-xs whitespace-nowrap text-muted-foreground">solde {formatGnf(e.balanceAfter)}</p>
                </div>
              </li>
            ))}
          </ul>
          {entries.data.pageCount > 1 && (
            <div className="px-4 pb-4">
              <Pagination page={entries.data.page} pageCount={entries.data.pageCount} total={entries.data.total} onPageChange={setPage} noun="opération" />
            </div>
          )}
        </>
      )}
    </Card>
  );
}

/** Motif d'une ligne du registre, avec un lien vers le document d'origine (facture, reçu, avoir). */
function EntrySource({ entry: e }: { entry: BalanceEntry }) {
  const text = e.reason ?? "—";
  if (!e.sourceId) return <>{text}</>;
  if (e.sourceType === "sale" || e.sourceType === "sale.cancel") {
    return (
      <Link to={`/ventes/${e.sourceId}`} className="text-primary hover:underline">
        {text}
      </Link>
    );
  }
  if (e.sourceType === "service_order") {
    return (
      <Link to={`/services/prestations/${e.sourceId}`} className="text-primary hover:underline">
        {text}
      </Link>
    );
  }
  if (e.sourceType === "supplier_invoice" || e.sourceType === "supplier_invoice.cancel") {
    return (
      <Link to={`/achats/factures/${e.sourceId}`} className="text-primary hover:underline">
        {text}
      </Link>
    );
  }
  const doc = e.sourceType === "receipt" ? ("recu" as const) : e.sourceType === "sale.return" ? ("avoir" as const) : null;
  if (!doc) return <>{text}</>;
  return (
    <button type="button" className="inline-flex items-center gap-1 text-primary hover:underline" onClick={() => printDocument(doc, e.sourceId!, "ticket")}>
      {text}
      <Printer className="size-3.5" />
    </button>
  );
}
