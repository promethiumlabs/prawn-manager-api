export interface FarmDTO {
  id: string;
  tenantId: string;
  farmerId: string;
  name: string;
  location: string;
  owner: string;
  pondsCount?: number;
  ponds?: any[];
  created: string;
  updated: string;
}
