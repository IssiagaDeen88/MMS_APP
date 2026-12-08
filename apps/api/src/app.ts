import cookieParser from "cookie-parser";
import cors from "cors";
import express, { type Express, type Router } from "express";
import helmet from "helmet";
import { pinoHttp } from "pino-http";
import { apiDocsEnabled, env } from "./config/env.js";
import { docsRouter } from "./docs/docs.routes.js";
import { logger } from "./lib/logger.js";
import { errorHandler } from "./middlewares/error-handler.js";
import { notFound } from "./middlewares/not-found.js";
import { auditRouter } from "./modules/audit/audit.routes.js";
import { notificationsRouter } from "./modules/notifications/notifications.routes.js";
import { offlineRouter } from "./modules/offline/offline.routes.js";
import { searchRouter } from "./modules/search/search.routes.js";
import { authRouter } from "./modules/auth/auth.routes.js";
import { branchesRouter } from "./modules/branches/branches.routes.js";
import { categoriesRouter } from "./modules/catalog/categories.routes.js";
import { unitsRouter } from "./modules/catalog/units.routes.js";
import { cashRegistersRouter } from "./modules/cash-registers/cash-registers.routes.js";
import { paymentMethodsRouter } from "./modules/payment-methods/payment-methods.routes.js";
import { inventoriesRouter, stockRouter } from "./modules/stock/stock.routes.js";
import { productsRouter } from "./modules/products/products.routes.js";
import { customersRouter } from "./modules/customers/customers.routes.js";
import { suppliersRouter } from "./modules/suppliers/suppliers.routes.js";
import { cashRouter } from "./modules/cash/cash.routes.js";
import { cartsRouter, posRouter, quotesRouter, receiptsRouter, salesRouter } from "./modules/sales/sales.routes.js";
import { goodsReceiptsRouter, purchaseOrdersRouter, purchasesLookupRouter, supplierInvoicesRouter, supplierPaymentsRouter, supplierReturnsRouter } from "./modules/purchases/purchases.routes.js";
import { serviceCategoriesRouter, serviceOrdersRouter, servicesRouter } from "./modules/services/services.routes.js";
import { dashboardRouter } from "./modules/dashboard/dashboard.routes.js";
import { reportsRouter } from "./modules/reports/reports.routes.js";
import { financeRouter } from "./modules/finance/finance.routes.js";
import { rolesRouter } from "./modules/roles/roles.routes.js";
import { settingsRouter } from "./modules/settings/settings.routes.js";
import { usersRouter } from "./modules/users/users.routes.js";
import { healthRouter } from "./routes/health.js";

/**
 * Modules de l'API et leur adresse. Servent aussi à la documentation (docs/openapi.ts), qui parcourt
 * ces routeurs pour lister chaque route avec ses droits.
 */
export const API_MODULES: readonly (readonly [string, Router])[] = [
  ["/api/v1/health", healthRouter],
  ["/api/v1/auth", authRouter],
  ["/api/v1/users", usersRouter],
  ["/api/v1/roles", rolesRouter],
  ["/api/v1/branches", branchesRouter],
  ["/api/v1/settings", settingsRouter],
  ["/api/v1/payment-methods", paymentMethodsRouter],
  ["/api/v1/cash-registers", cashRegistersRouter],
  ["/api/v1/categories", categoriesRouter],
  ["/api/v1/units", unitsRouter],
  ["/api/v1/products", productsRouter],
  ["/api/v1/stock", stockRouter],
  ["/api/v1/inventories", inventoriesRouter],
  ["/api/v1/customers", customersRouter],
  ["/api/v1/suppliers", suppliersRouter],
  ["/api/v1/cash", cashRouter],
  ["/api/v1/carts", cartsRouter],
  ["/api/v1/pos", posRouter],
  ["/api/v1/sales", salesRouter],
  ["/api/v1/quotes", quotesRouter],
  ["/api/v1/receipts", receiptsRouter],
  ["/api/v1/dashboard", dashboardRouter],
  ["/api/v1/reports", reportsRouter],
  ["/api/v1/finance", financeRouter],
  ["/api/v1/audit", auditRouter],
  ["/api/v1/notifications", notificationsRouter],
  ["/api/v1/offline", offlineRouter],
  ["/api/v1/search", searchRouter],
  ["/api/v1/service-categories", serviceCategoriesRouter],
  ["/api/v1/services", servicesRouter],
  ["/api/v1/service-orders", serviceOrdersRouter],
  ["/api/v1/purchases/lookup", purchasesLookupRouter],
  ["/api/v1/purchase-orders", purchaseOrdersRouter],
  ["/api/v1/goods-receipts", goodsReceiptsRouter],
  ["/api/v1/supplier-returns", supplierReturnsRouter],
  ["/api/v1/supplier-invoices", supplierInvoicesRouter],
  ["/api/v1/supplier-payments", supplierPaymentsRouter],
];

/** Construit l'application Express (sans la démarrer, pour pouvoir la tester). */
export function createApp(): Express {
  const app = express();

  app.disable("x-powered-by");
  app.set("trust proxy", 1);

  app.use(helmet());
  app.use(cors({ origin: env.WEB_ORIGIN, credentials: true }));
  app.use(express.json({ limit: "1mb" }));
  app.use(cookieParser());
  app.use(pinoHttp({ logger }));

  for (const [path, router] of API_MODULES) app.use(path, router);
  if (apiDocsEnabled) app.use("/api/v1/docs", docsRouter(API_MODULES));

  app.use(notFound);
  app.use(errorHandler);

  return app;
}
