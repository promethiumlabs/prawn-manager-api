export interface TenantMasterDTO {
  id: string; // Master user ID
  tenantId: string;
  tenantName: string;
  role: "MASTER";
  name: string;
  username: string;
  active: boolean;
  created: string;
  farmersCount: number;
}
