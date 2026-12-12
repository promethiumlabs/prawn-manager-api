import type { MovementKind } from "@prisma/client";

export interface StockMovementDTO {
  id: string;
  tenantId: string;
  productId: string;
  farmerId: string | null;
  kind: MovementKind;
  quantity: string;
  date: Date;
  product?: {
    id: string;
    code: string;
    name: string;
    unit: string;
  } | undefined;
  farmer?: {
    id: string;
    name: string;
  } | null | undefined;
}

export interface InventorySummaryDTO {
  productId: string;
  productCode: string;
  productName: string;
  unit: string;
  totalReceived: string;
  totalSupplied: string;
  currentStock: string;
  lowStockThreshold: string;
  isLowStock: boolean;
}
