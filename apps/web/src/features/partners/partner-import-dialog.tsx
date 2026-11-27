import {
  CUSTOMER_IMPORT_COLUMNS,
  formatGnf,
  PARTNER_IMPORT_MAX_BYTES,
  PARTNER_IMPORT_MAX_ROWS,
  SUPPLIER_IMPORT_COLUMNS,
  type PartnerImportPreviewRow,
} from "@micka/shared";
import { Wallet } from "lucide-react";
import { CsvImportDialog, type PreviewColumn } from "@/components/csv-import-dialog";
import { usePartnerImport, type PartnerKind } from "./api";
import { formatPhone, PARTNER_CONFIG } from "./config";

/** Import de clients ou de fournisseurs : modèle → aperçu → import en tout ou rien. */
export function PartnerImportDialog({ kind, onClose }: { kind: PartnerKind; onClose: () => void }) {
  const config = PARTNER_CONFIG[kind];
  const { preview, run } = usePartnerImport(kind);
  const columns: PreviewColumn<PartnerImportPreviewRow>[] = [
    { header: "Nom", className: "font-medium", cell: (p) => p.name },
    ...(kind === "supplier" ? [{ header: "Contact", cell: (p: PartnerImportPreviewRow) => p.contactName ?? "—" }] : []),
    { header: "Téléphone", className: "whitespace-nowrap", cell: (p) => formatPhone(p.phone) },
    ...(kind === "customer"
      ? [{ header: "Plafond", className: "text-right whitespace-nowrap", cell: (p: PartnerImportPreviewRow) => (p.creditLimit ? formatGnf(p.creditLimit) : "—") }]
      : []),
    { header: "Solde dû", className: "text-right whitespace-nowrap", cell: (p) => (p.openingBalance ? formatGnf(p.openingBalance) : "—") },
  ];

  return (
    <CsvImportDialog
      title={`Importer des ${config.many}`}
      noun={{ one: config.one, many: config.many }}
      templatePath={`/${kind === "customer" ? "customers" : "suppliers"}/import/template`}
      templateName={`modele-import-${config.many}.csv`}
      columns={kind === "customer" ? CUSTOMER_IMPORT_COLUMNS : SUPPLIER_IMPORT_COLUMNS}
      maxRows={PARTNER_IMPORT_MAX_ROWS}
      maxBytes={PARTNER_IMPORT_MAX_BYTES}
      requiredHint={
        <>
          Seul le <strong className="text-foreground">nom</strong> est obligatoire.
        </>
      }
      preview={preview}
      run={run}
      previewColumns={columns}
      extra={(a) =>
        a.totalOpeningBalance > 0 && (
          <p className="flex items-center gap-1.5 text-sm">
            <Wallet className="size-4 text-primary" />
            Soldes de départ repris : <strong>{formatGnf(a.totalOpeningBalance)}</strong>
            <span className="text-muted-foreground">({kind === "customer" ? "créances" : "dettes"}, tracées dans l'historique de chaque fiche)</span>
          </p>
        )
      }
      done={(r) => ({
        count: r.created,
        detail: r.openingBalances > 0 ? `${r.openingBalances} solde(s) de départ repris, pour ${formatGnf(r.totalOpeningBalance)}` : "aucun solde de départ",
      })}
      onClose={onClose}
    />
  );
}
