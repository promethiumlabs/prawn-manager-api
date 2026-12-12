export interface ProductDTO {
  id: string;
  tenantId: string;
  code: string;
  name: string;
  unit: string;
  stock: string;
  lowStock: string;
  active: boolean;
  createdAt: Date;
  updatedAt: Date;
}
