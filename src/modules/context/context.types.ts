import type { FarmDTO } from "../farms/farm.types.js";
import type { PondDTO } from "../ponds/pond.types.js";

export interface ContextSelectionDTO {
  farmerId: string;
  farmId: string | null;
  pondId: string | null;
  lastDate: string | null;
  updatedAt: string;
  availableFarms: FarmDTO[];
  availablePonds: PondDTO[];
}

export interface UpdateSelectionInput {
  tenantId?: string;
  farmerId?: string;
  farmId?: string | null;
  pondId?: string | null;
  lastDate?: string | null;
}
