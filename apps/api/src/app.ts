import cookieParser from "cookie-parser";
import cors from "cors";
import express, { type Express } from "express";
import helmet from "helmet";
import { pinoHttp } from "pino-http";
import { env } from "./config/env.js";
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

  app.use("/api/health", healthRouter);
  app.use("/api/auth", authRouter);
  app.use("/api/users", usersRouter);
  app.use("/api/roles", rolesRouter);
  app.use("/api/branches", branchesRouter);
  app.use("/api/settings", settingsRouter);
  app.use("/api/payment-methods", paymentMethodsRouter);
  app.use("/api/cash-registers", cashRegistersRouter);
  app.use("/api/categories", categoriesRouter);
  app.use("/api/units", unitsRouter);
  app.use("/api/products", productsRouter);
  app.use("/api/stock", stockRouter);
  app.use("/api/inventories", inventoriesRouter);
  app.use("/api/customers", customersRouter);
  app.use("/api/suppliers", suppliersRouter);
  app.use("/api/cash", cashRouter);
  app.use("/api/carts", cartsRouter);
  app.use("/api/pos", posRouter);
  app.use("/api/sales", salesRouter);
  app.use("/api/quotes", quotesRouter);
  app.use("/api/receipts", receiptsRouter);
  app.use("/api/dashboard", dashboardRouter);
  app.use("/api/reports", reportsRouter);
  app.use("/api/finance", financeRouter);
  app.use("/api/audit", auditRouter);
  app.use("/api/notifications", notificationsRouter);
  app.use("/api/offline", offlineRouter);
  app.use("/api/search", searchRouter);
  app.use("/api/service-categories", serviceCategoriesRouter);
  app.use("/api/services", servicesRouter);
  app.use("/api/service-orders", serviceOrdersRouter);
  app.use("/api/purchases/lookup", purchasesLookupRouter);
  app.use("/api/purchase-orders", purchaseOrdersRouter);
  app.use("/api/goods-receipts", goodsReceiptsRouter);
  app.use("/api/supplier-returns", supplierReturnsRouter);
  app.use("/api/supplier-invoices", supplierInvoicesRouter);
  app.use("/api/supplier-payments", supplierPaymentsRouter);

  app.use(notFound);
  app.use(errorHandler);

  return app;
}
