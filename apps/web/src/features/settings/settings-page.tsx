import { AlertCircle, Building2, Cog, CreditCard, FileText, Loader2, Lock, SlidersHorizontal, Store } from "lucide-react";
import { useSearchParams } from "react-router";
import { Alert } from "@/components/ui/alert";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useAuth } from "@/features/auth/auth-context";
import { ApiError } from "@/lib/api-client";
import { useSettings } from "./api";
import { BranchTab } from "./branch-tab";
import { CompanyTab } from "./company-tab";
import { InvoicesTab } from "./invoices-tab";
import { PaymentMethodsTab } from "./payment-methods-tab";
import { RulesTab } from "./rules-tab";

const TABS = [
  { value: "entreprise", label: "Entreprise", icon: Building2 },
  { value: "factures", label: "Factures & numérotation", icon: FileText },
  { value: "regles", label: "Règles & seuils", icon: SlidersHorizontal },
  { value: "paiements", label: "Modes de paiement", icon: CreditCard },
  { value: "agence", label: "Agence & caisses", icon: Store },
] as const;

/** Paramètres de l'entreprise (section 4.11). L'onglet ouvert est gardé dans l'adresse (?onglet=…). */
export function SettingsPage() {
  const { hasPermission } = useAuth();
  const editable = hasPermission("settings.update");
  const settings = useSettings();
  const [params, setParams] = useSearchParams();
  const tab = TABS.some((t) => t.value === params.get("onglet")) ? params.get("onglet")! : "entreprise";

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-3">
        <div className="flex size-11 items-center justify-center rounded-xl bg-secondary text-primary">
          <Cog className="size-6" />
        </div>
        <div>
          <h1 className="text-2xl font-bold">Paramètres</h1>
          <p className="text-sm text-muted-foreground">Identité de l'entreprise, facturation, règles de gestion et moyens d'encaissement.</p>
        </div>
      </div>

      {!editable && (
        <Alert variant="info">
          <Lock />
          <span>Consultation seule : vous n'avez pas la permission de modifier les paramètres.</span>
        </Alert>
      )}

      {settings.isError ? (
        <Alert variant="destructive">
          <AlertCircle />
          <span>{settings.error instanceof ApiError ? settings.error.message : "Impossible de charger les paramètres."}</span>
        </Alert>
      ) : !settings.data ? (
        <div className="flex items-center justify-center gap-3 py-16 text-muted-foreground">
          <Loader2 className="size-5 animate-spin" /> Chargement…
        </div>
      ) : (
        <Tabs value={tab} onValueChange={(value) => setParams({ onglet: value }, { replace: true })}>
          <TabsList className="w-full">
            {TABS.map((t) => (
              <TabsTrigger key={t.value} value={t.value}>
                <t.icon />
                {t.label}
              </TabsTrigger>
            ))}
          </TabsList>
          <TabsContent value="entreprise">
            <CompanyTab settings={settings.data} editable={editable} />
          </TabsContent>
          <TabsContent value="factures">
            <InvoicesTab settings={settings.data} editable={editable} />
          </TabsContent>
          <TabsContent value="regles">
            <RulesTab settings={settings.data} editable={editable} />
          </TabsContent>
          <TabsContent value="paiements">
            <PaymentMethodsTab editable={editable} />
          </TabsContent>
          <TabsContent value="agence">
            <BranchTab editable={editable} />
          </TabsContent>
        </Tabs>
      )}
    </div>
  );
}
