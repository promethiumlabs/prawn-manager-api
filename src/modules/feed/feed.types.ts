export interface FeedRecordDTO {
  id: string;
  tenantId: string;
  farmerId: string;
  pondId: string;
  date: string;
  quantities: Record<string, number>;
  feedCodeId: string | null;
  applications: string[];
  editor: string;
  edited: Date;
  totalFeed: number;
  cumulativeFeed: number;
  doc: number;
  feedCode?: {
    id: string;
    name: string;
  } | null;
  pond?: {
    id: string;
    number: string;
    stockingDate: string;
  };
}
