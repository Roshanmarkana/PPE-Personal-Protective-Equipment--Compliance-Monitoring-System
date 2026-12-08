import { z } from 'zod';
import { paginationQuerySchema } from '../../utils/pagination.js';

export const createDetectionSchema = z.object({
  session_id: z.string().optional().nullable(),
  employee_id: z.string().optional().nullable(),
  identification_method: z.enum(['face', 'rfid', 'unknown']).default('unknown'),
  detected_at: z.coerce.date().optional(),
  snapshot_storage_path: z.string().max(500).optional().or(z.literal('')),
  confidence: z.number().min(0).max(1).optional().nullable(),
  detected_ppe_items: z.array(z.string()).optional(),
  missing_ppe_items: z.array(z.string()).optional(),
  zone_id: z.string().optional().nullable(),
});

export const detectionIdParamSchema = z.object({
  id: z.string().uuid('Invalid detection UUID'),
});

export const detectionQuerySchema = paginationQuerySchema.extend({
  session_id: z.string().uuid().optional(),
  employee_id: z.string().uuid().optional(),
  identification_method: z.string().optional(),
});

export type CreateDetectionInput = z.infer<typeof createDetectionSchema>;
export type DetectionQueryInput = z.infer<typeof detectionQuerySchema>;
