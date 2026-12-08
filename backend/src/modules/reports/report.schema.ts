import { z } from 'zod';

export const employeeReportParamSchema = z.object({
  id: z.string().uuid('Invalid employee UUID'),
});
