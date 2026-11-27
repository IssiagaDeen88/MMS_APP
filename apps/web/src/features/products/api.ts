import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api-client";
import type { ProductImportAnalysis, ProductImportResult } from "@micka/shared";
import { postFile, uploadBinary } from "@/lib/api-files";
import type { Page } from "@/features/users/types";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface Category {
  id: string;
  name: string;
  parentId: string | null;
  isActive: boolean;
  productsCount: number;
  childrenCount: number;
}

export interface Unit {
  id: string;
  name: string;
  symbol: string;
  allowsDecimal: boolean;
  productsCount: number;
}

export type StockStatus = "ok" | "low" | "out" | "untracked";

export interface Product {
  id: string;
  reference: string;
  barcode: string | null;
  name: string;
  description: string | null;
  imageUrl: string | null;
  purchasePrice: number;
  salePrice: number;
  alertThreshold: number;
  trackStock: boolean;
  isActive: boolean;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
  category: { id: string; name: string; parentId: string | null } | null;
  unit: { id: string; name: string; symbol: string; allowsDecimal: boolean } | null;
  stock: { quantity: number; averageCost: number; value: number };
  stockStatus: StockStatus;
  margin: { amount: number; rate: number | null; basis: "averageCost" | "purchasePrice" };
}

export interface ProductDetail extends Product {
  createdBy: { id: string; fullName: string } | null;
  movementsCount: number;
}

export interface ProductListParams {
  q?: string;
  categoryId?: string;
  status?: "active" | "archived" | "all";
  stockAlert?: "low" | "out" | "";
  page: number;
}

export interface ProductPayload {
  name: string;
  reference: string;
  barcode: string;
  description: string;
  categoryId: string;
  unitId: string;
  purchasePrice: number;
  salePrice: number;
  alertThreshold: number;
  trackStock: boolean;
  initialStock?: { quantity: number; unitCost: number };
}

export const productKeys = {
  all: ["products"] as const,
  list: (p: ProductListParams) => ["products", "list", p] as const,
  detail: (id: string) => ["products", "detail", id] as const,
  categories: ["categories"] as const,
  units: ["units"] as const,
};

const qs = (params: Record<string, string | number | undefined>) => {
  const s = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== "") s.set(k, String(v));
  return s.toString() ? `?${s}` : "";
};

// ---------------------------------------------------------------------------
// Lecture
// ---------------------------------------------------------------------------

export const useProducts = (params: ProductListParams) =>
  useQuery({
    queryKey: productKeys.list(params),
    queryFn: ({ signal }) => api.request<Page<Product>>(`/products${qs({ ...params, pageSize: 20 })}`, { signal }),
    placeholderData: keepPreviousData,
  });

export const useProduct = (id: string | undefined) =>
  useQuery({
    queryKey: productKeys.detail(id ?? ""),
    queryFn: ({ signal }) => api.request<ProductDetail>(`/products/${id}`, { signal }),
    enabled: !!id,
  });

export const useCategories = () =>
  useQuery({ queryKey: productKeys.categories, queryFn: ({ signal }) => api.request<Category[]>("/categories", { signal }) });

export const useUnits = () => useQuery({ queryKey: productKeys.units, queryFn: ({ signal }) => api.request<Unit[]>("/units", { signal }) });

// ---------------------------------------------------------------------------
// Écriture
// ---------------------------------------------------------------------------

function useInvalidate() {
  const queryClient = useQueryClient();
  return () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: productKeys.all }),
      queryClient.invalidateQueries({ queryKey: productKeys.categories }),
      queryClient.invalidateQueries({ queryKey: productKeys.units }),
    ]);
}

/** Import CSV : analyse (aucun enregistrement), puis import en tout ou rien. */
export function useProductImport() {
  const invalidate = useInvalidate();
  const queryClient = useQueryClient();
  return {
    preview: useMutation({
      mutationFn: (file: Blob) => postFile<ProductImportAnalysis>("/products/import/preview", file, "Analyse du fichier impossible."),
    }),
    run: useMutation({
      mutationFn: (file: Blob) => postFile<ProductImportResult>("/products/import", file, "Import impossible."),
      onSuccess: () => Promise.all([invalidate(), queryClient.invalidateQueries({ queryKey: ["stock"] })]),
    }),
  };
}

export function useProductMutations() {
  const invalidate = useInvalidate();
  return {
    create: useMutation({
      mutationFn: (body: ProductPayload) => api.request<ProductDetail>("/products", { method: "POST", body }),
      onSuccess: invalidate,
    }),
    update: useMutation({
      mutationFn: ({ id, ...body }: Partial<ProductPayload> & { id: string }) =>
        api.request<ProductDetail>(`/products/${id}`, { method: "PATCH", body }),
      onSuccess: invalidate,
    }),
    archive: useMutation({
      mutationFn: ({ id, archived }: { id: string; archived: boolean }) =>
        api.request<ProductDetail>(`/products/${id}/${archived ? "archive" : "restore"}`, { method: "POST", body: {} }),
      onSuccess: invalidate,
    }),
    uploadImage: useMutation({
      mutationFn: ({ id, image }: { id: string; image: Blob }) => uploadBinary<ProductDetail>(`/products/${id}/image`, image, "Envoi de l'image impossible."),
      onSuccess: invalidate,
    }),
    removeImage: useMutation({
      mutationFn: (id: string) => api.request<ProductDetail>(`/products/${id}/image`, { method: "DELETE" }),
      onSuccess: invalidate,
    }),
  };
}

export function useCategoryMutations() {
  const invalidate = useInvalidate();
  return {
    create: useMutation({
      mutationFn: (body: { name: string; parentId: string | null }) => api.request<Category>("/categories", { method: "POST", body }),
      onSuccess: invalidate,
    }),
    update: useMutation({
      mutationFn: ({ id, ...body }: { id: string; name?: string; parentId?: string | null; isActive?: boolean }) =>
        api.request<Category>(`/categories/${id}`, { method: "PATCH", body }),
      onSuccess: invalidate,
    }),
    remove: useMutation({
      mutationFn: (id: string) => api.request<void>(`/categories/${id}`, { method: "DELETE" }),
      onSuccess: invalidate,
    }),
  };
}

export function useUnitMutations() {
  const invalidate = useInvalidate();
  return {
    create: useMutation({
      mutationFn: (body: { name: string; symbol: string; allowsDecimal: boolean }) => api.request<Unit>("/units", { method: "POST", body }),
      onSuccess: invalidate,
    }),
    addCommon: useMutation({
      mutationFn: () => api.request<{ added: number; units: Unit[] }>("/units/common", { method: "POST", body: {} }),
      onSuccess: invalidate,
    }),
    update: useMutation({
      mutationFn: ({ id, ...body }: { id: string; name?: string; symbol?: string; allowsDecimal?: boolean }) =>
        api.request<Unit>(`/units/${id}`, { method: "PATCH", body }),
      onSuccess: invalidate,
    }),
    remove: useMutation({
      mutationFn: (id: string) => api.request<void>(`/units/${id}`, { method: "DELETE" }),
      onSuccess: invalidate,
    }),
  };
}

/** Catégories triées en arbre : chaque catégorie suivie de ses sous-catégories. */
export function categoryTree(categories: Category[]): (Category & { depth: number })[] {
  const roots = categories.filter((c) => !c.parentId);
  return roots.flatMap((root) => [
    { ...root, depth: 0 },
    ...categories.filter((c) => c.parentId === root.id).map((c) => ({ ...c, depth: 1 })),
  ]);
}
