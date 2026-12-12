import type { ConfigType } from "@prisma/client";

export interface ConfigurationDTO {
  id: string;
  tenantId: string;
  type: ConfigType;
  name: string;
  time: string | null;
  active: boolean;
  created: Date;
  updated: Date;
}

export interface ConfigurationAssignmentDTO {
  id: string;
  tenantId: string;
  configurationId: string;
  farmerId: string | null;
  pondId: string | null;
  configuration?: ConfigurationDTO;
}

export interface ApplicableConfigurationsDTO {
  feedCodes: ConfigurationDTO[];
  feedingTimings: ConfigurationDTO[];
  applications: ConfigurationDTO[];
}
