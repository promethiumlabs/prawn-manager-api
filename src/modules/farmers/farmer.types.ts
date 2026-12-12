export interface FarmerDTO {
  id: string;
  userId: string;
  tenantId: string;
  name: string;
  username: string;
  active: boolean;
  created: string;
  farmsCount?: number;
  farms?: any[];
}
