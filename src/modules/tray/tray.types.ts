export interface TrayRecordDTO {
  id: string;
  tenantId: string;
  farmerId: string;
  pondId: string;
  date: string;
  quantities: Record<string, number>;
  editor: string;
  edited: Date;
  totalQuantity: number;
  doc: number;
  pond?: {
    id: string;
    number: string;
    stockingDate: string;
  };
}
