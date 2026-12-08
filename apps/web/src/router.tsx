import { lazy, Suspense, type ComponentType, type ReactNode } from "react";
import { createBrowserRouter, Navigate } from "react-router";
import { NAV_ITEMS } from "@/config/navigation";
import { AccountPasswordPage, ForcedChangePasswordPage } from "@/features/auth/change-password";
import { FullPageLoader, RedirectIfAuthenticated, RequireAuth, RequireModule } from "@/features/auth/guards";
import { LoginPage } from "@/features/auth/login-page";
import { AppLayout } from "@/layouts/app-layout";
import { ComingSoonPage } from "@/pages/coming-soon-page";
import { HomeRedirect } from "@/pages/home-redirect";
import { NotFoundPage } from "@/pages/not-found-page";
import { PrivacyPage } from "@/pages/privacy-page";
import { RouteErrorPage } from "@/pages/route-error-page";

/**
 * Chaque module est chargé à la demande (découpage du JavaScript) :
 * l'écran de connexion et le menu s'affichent vite, même sur une connexion mobile lente.
 */
function lazyPage<M>(loader: () => Promise<M>, pick: (m: M) => ComponentType): ReactNode {
  const Page = lazy(async () => ({ default: pick(await loader()) }));
  return (
    <Suspense fallback={<FullPageLoader />}>
      <Page />
    </Suspense>
  );
}

const users = () => import("@/features/users/module");
const settings = () => import("@/features/settings/settings-page");
const products = () => import("@/features/products/module");
const partners = () => import("@/features/partners/module");
const sales = () => import("@/features/sales/module");
const purchases = () => import("@/features/purchases/module");
const services = () => import("@/features/services/module");
const finance = () => import("@/features/finance/module");
const dashboard = () => import("@/features/dashboard/module");
const reports = () => import("@/features/reports/module");
const audit = () => import("@/features/audit/module");
const notifications = () => import("@/features/notifications/module");

/** Rubriques déjà développées : elles ont leurs propres routes ci-dessous. */
const DEVELOPED = new Set(["/tableau-de-bord", "/utilisateurs", "/parametres", "/produits", "/clients", "/fournisseurs", "/ventes", "/achats", "/services", "/finances", "/rapports", "/journal"]);

export const router = createBrowserRouter([
  {
    /** Une page qui plante affiche un écran d'erreur (et l'erreur est envoyée au suivi des erreurs). */
    errorElement: <RouteErrorPage />,
    children: [
      {
        path: "/connexion",
        element: (
          <RedirectIfAuthenticated>
            <LoginPage />
          </RedirectIfAuthenticated>
        ),
      },
      { path: "/changer-mot-de-passe", element: <ForcedChangePasswordPage /> },
      /** Page publique (sans connexion) : lien demandé par Google Play pour l'application mobile. */
      { path: "/confidentialite", element: <PrivacyPage /> },
      {
        element: <RequireAuth />,
        children: [
          { path: "/impression/:kind/:id", element: lazyPage(sales, (m) => m.PrintPage) },
          { path: "/impression-prestation/:id", element: <RequireModule modules={["services"]}>{lazyPage(services, (m) => m.ServicePrintPage)}</RequireModule> },
          { path: "/impression-achat/:kind/:id", element: <RequireModule modules={["purchases"]}>{lazyPage(purchases, (m) => m.PurchasePrintPage)}</RequireModule> },
          {
            element: <AppLayout />,
            children: [
              { index: true, element: <HomeRedirect /> },
    
              // Tableau de bord
              { path: "/tableau-de-bord", element: <RequireModule modules={["dashboard"]}>{lazyPage(dashboard, (m) => m.DashboardPage)}</RequireModule> },
    
              // Utilisateurs & permissions
              {
                path: "/utilisateurs",
                element: <RequireModule modules={["users", "roles"]}>{lazyPage(users, (m) => m.UsersSection)}</RequireModule>,
                children: [
                  { index: true, element: lazyPage(users, (m) => m.UsersListPage) },
                  { path: "roles", element: lazyPage(users, (m) => m.RolesListPage) },
                  { path: "roles/:id", element: lazyPage(users, (m) => m.RoleEditorRoute) },
                ],
              },
              {
                path: "/utilisateurs/:id",
                element: <RequireModule modules={["users"]}>{lazyPage(users, (m) => m.UserDetailPage)}</RequireModule>,
              },
    
              // Paramètres
              {
                path: "/parametres",
                element: <RequireModule modules={["settings"]}>{lazyPage(settings, (m) => m.SettingsPage)}</RequireModule>,
              },
    
              // Produits & stocks
              {
                path: "/produits",
                element: <RequireModule modules={["products", "stock"]}>{lazyPage(products, (m) => m.ProductsSection)}</RequireModule>,
                children: [
                  { index: true, element: lazyPage(products, (m) => m.ProductsListPage) },
                  { path: "categories", element: lazyPage(products, (m) => m.CategoriesPage) },
                  { path: "unites", element: lazyPage(products, (m) => m.UnitsPage) },
                  { path: "stock", element: lazyPage(products, (m) => m.StockOverviewPage) },
                  { path: "mouvements", element: lazyPage(products, (m) => m.MovementsPage) },
                  { path: "inventaires", element: lazyPage(products, (m) => m.InventoriesPage) },
                ],
              },
              {
                path: "/produits/nouveau",
                element: <RequireModule modules={["products"]}>{lazyPage(products, (m) => m.ProductNewPage)}</RequireModule>,
              },
              {
                path: "/produits/inventaires/:id",
                element: <RequireModule modules={["stock"]}>{lazyPage(products, (m) => m.InventoryPage)}</RequireModule>,
              },
              {
                path: "/produits/:id",
                element: <RequireModule modules={["products", "stock"]}>{lazyPage(products, (m) => m.ProductDetailPage)}</RequireModule>,
              },
    
              // Ventes & caisse
              {
                path: "/ventes",
                element: <RequireModule modules={["sales", "cash"]}>{lazyPage(sales, (m) => m.SalesSection)}</RequireModule>,
                children: [
                  { index: true, element: lazyPage(sales, (m) => m.PosPage) },
                  { path: "historique", element: lazyPage(sales, (m) => m.SalesListPage) },
                  { path: "sessions", element: lazyPage(sales, (m) => m.SessionsPage) },
                  { path: "devis", element: lazyPage(sales, (m) => m.QuotesPage) },
                  { path: "abandons", element: lazyPage(sales, (m) => m.AbandonedCartsPage) },
                ],
              },
              { path: "/ventes/devis/:id", element: <RequireModule modules={["sales"]}>{lazyPage(sales, (m) => m.QuoteDetailPage)}</RequireModule> },
              { path: "/ventes/sessions/:id", element: <RequireModule modules={["cash"]}>{lazyPage(sales, (m) => m.SessionDetailPage)}</RequireModule> },
              { path: "/ventes/:id", element: <RequireModule modules={["sales"]}>{lazyPage(sales, (m) => m.SaleDetailPage)}</RequireModule> },
    
              // Achats
              {
                path: "/achats",
                element: <RequireModule modules={["purchases"]}>{lazyPage(purchases, (m) => m.PurchasesSection)}</RequireModule>,
                children: [
                  { index: true, element: lazyPage(purchases, (m) => m.OrdersListPage) },
                  { path: "receptions", element: lazyPage(purchases, (m) => m.ReceiptsListPage) },
                  { path: "factures", element: lazyPage(purchases, (m) => m.InvoicesListPage) },
                  { path: "reglements", element: lazyPage(purchases, (m) => m.PaymentsListPage) },
                  { path: "retours", element: lazyPage(purchases, (m) => m.ReturnsListPage) },
                ],
              },
              { path: "/achats/commandes/nouvelle", element: <RequireModule modules={["purchases"]}>{lazyPage(purchases, (m) => m.OrderNewPage)}</RequireModule> },
              { path: "/achats/commandes/:id/modifier", element: <RequireModule modules={["purchases"]}>{lazyPage(purchases, (m) => m.OrderEditPage)}</RequireModule> },
              { path: "/achats/commandes/:id", element: <RequireModule modules={["purchases"]}>{lazyPage(purchases, (m) => m.OrderDetailPage)}</RequireModule> },
              { path: "/achats/receptions/nouvelle", element: <RequireModule modules={["purchases"]}>{lazyPage(purchases, (m) => m.ReceiptNewPage)}</RequireModule> },
              { path: "/achats/receptions/:id", element: <RequireModule modules={["purchases"]}>{lazyPage(purchases, (m) => m.ReceiptDetailPage)}</RequireModule> },
              { path: "/achats/factures/:id", element: <RequireModule modules={["purchases"]}>{lazyPage(purchases, (m) => m.InvoiceDetailPage)}</RequireModule> },
    
              // Services
              {
                path: "/services",
                element: <RequireModule modules={["services"]}>{lazyPage(services, (m) => m.ServicesSection)}</RequireModule>,
                children: [
                  { index: true, element: lazyPage(services, (m) => m.ServiceOrdersPage) },
                  { path: "catalogue", element: lazyPage(services, (m) => m.ServiceCatalogPage) },
                ],
              },
              { path: "/services/prestations/:id", element: <RequireModule modules={["services"]}>{lazyPage(services, (m) => m.ServiceOrderDetailPage)}</RequireModule> },
    
              // Finances & trésorerie
              {
                path: "/finances",
                element: <RequireModule modules={["finance"]}>{lazyPage(finance, (m) => m.FinanceSection)}</RequireModule>,
                children: [
                  { index: true, element: lazyPage(finance, (m) => m.FinanceIndex) },
                  { path: "journal", element: lazyPage(finance, (m) => m.JournalPage) },
                  { path: "depenses", element: lazyPage(finance, (m) => m.ExpensesPage) },
                  { path: "transferts", element: lazyPage(finance, (m) => m.TransfersPage) },
                  { path: "categories", element: lazyPage(finance, (m) => m.ExpenseCategoriesPage) },
                ],
              },
    
              // Rapports
              { path: "/rapports", element: <RequireModule modules={["reports"]}>{lazyPage(reports, (m) => m.ReportsIndexPage)}</RequireModule> },
              { path: "/rapports/:key", element: <RequireModule modules={["reports"]}>{lazyPage(reports, (m) => m.ReportPage)}</RequireModule> },
    
              // Journal d'audit
              { path: "/journal", element: <RequireModule modules={["audit"]}>{lazyPage(audit, (m) => m.AuditPage)}</RequireModule> },
    
              // Clients & fournisseurs
              { path: "/clients", element: <RequireModule modules={["customers"]}>{lazyPage(partners, (m) => m.CustomersListPage)}</RequireModule> },
              { path: "/clients/:id", element: <RequireModule modules={["customers"]}>{lazyPage(partners, (m) => m.CustomerDetailPage)}</RequireModule> },
              { path: "/fournisseurs", element: <RequireModule modules={["suppliers"]}>{lazyPage(partners, (m) => m.SuppliersListPage)}</RequireModule> },
              { path: "/fournisseurs/:id", element: <RequireModule modules={["suppliers"]}>{lazyPage(partners, (m) => m.SupplierDetailPage)}</RequireModule> },
    
              // Modules à venir : page provisoire.
              ...NAV_ITEMS.filter((item) => !DEVELOPED.has(item.path)).map((item) => ({
                path: item.path,
                element: (
                  <RequireModule modules={item.modules}>
                    <ComingSoonPage title={item.label} icon={item.icon} />
                  </RequireModule>
                ),
              })),
              { path: "/notifications", element: lazyPage(notifications, (m) => m.NotificationsPage) },
              { path: "/mon-compte/mot-de-passe", element: <AccountPasswordPage /> },
              { path: "/accueil", element: <Navigate to="/" replace /> },
              { path: "*", element: <NotFoundPage /> },
            ],
          },
        ],
      },
    ],
  },
]);
