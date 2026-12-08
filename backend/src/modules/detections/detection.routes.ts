import { FastifyInstance } from 'fastify';
import { detectionController } from './detection.controller.js';
import { adminAuthMiddleware } from '../../middleware/auth.middleware.js';

export async function detectionRoutes(app: FastifyInstance) {
  app.addHook('preHandler', adminAuthMiddleware);

  app.get(
    '/',
    {
      schema: {
        description: 'Get paginated AI detection events log',
        tags: ['Detections'],
        querystring: {
          type: 'object',
          properties: {
            page: { type: 'integer', default: 1 },
            limit: { type: 'integer', default: 20 },
            session_id: { type: 'string' },
            employee_id: { type: 'string' },
            identification_method: { type: 'string' },
          },
        },
      },
    },
    detectionController.getAll
  );

  app.get(
    '/:id',
    {
      schema: {
        description: 'Get detection record by ID',
        tags: ['Detections'],
      },
    },
    detectionController.getById
  );

  app.post(
    '/',
    {
      schema: {
        description: 'Ingest AI vision detection event from Python AI Worker',
        tags: ['Detections'],
        body: {
          type: 'object',
          properties: {
            session_id: { type: 'string', nullable: true },
            employee_id: { type: 'string', nullable: true },
            identification_method: { type: 'string', enum: ['face', 'rfid', 'unknown'], default: 'unknown' },
            snapshot_storage_path: { type: 'string', nullable: true },
            confidence: { type: 'number', minimum: 0, maximum: 1, nullable: true },
            detected_ppe_items: { type: 'array', items: { type: 'string' } },
            missing_ppe_items: { type: 'array', items: { type: 'string' } },
            zone_id: { type: 'string', nullable: true },
          },
        },
      },
    },
    detectionController.create
  );
}
