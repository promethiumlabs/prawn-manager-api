export interface SamplingRecordDTO {
  id: string;
  tenantId: string;
  farmerId: string;
  pondId: string;
  date: string;
  previous: number;
  present: number;
  weightGain: number;
  adg: number;
  sr: number;
  biomass: number;
  totalFeed: number;
  fcr: number;
  doc: number;
  editor: string;
  edited: Date;
  pond?: {
    id: string;
    number: string;
    stockingDate: string;
  };
}
