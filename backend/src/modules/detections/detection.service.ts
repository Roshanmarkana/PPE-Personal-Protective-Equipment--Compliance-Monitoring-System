import { detectionRepository } from './detection.repository.js';
import { sessionRepository } from '../sessions/session.repository.js';
import { zoneRepository } from '../zones/zone.repository.js';
import { violationRepository } from '../violations/violation.repository.js';
import { notificationRepository } from '../notifications/notification.repository.js';
import { cameraRepository } from '../cameras/camera.repository.js';
import { db } from '../../db/index.js';
import { ppeItems } from '../../db/schema/ppe-items.js';
import { CreateDetectionInput, DetectionQueryInput } from './detection.schema.js';
import { NotFoundError } from '../../utils/errors.js';
import { logger } from '../../utils/logger.js';

export class DetectionService {
  async getDetections(query: DetectionQueryInput) {
    return detectionRepository.findPaginated(query);
  }

  async getDetectionById(id: string) {
    const detection = await detectionRepository.findById(id);
    if (!detection) throw new NotFoundError(`Detection event with ID ${id}`);
    return detection;
  }

  async createDetection(input: CreateDetectionInput) {
    // 1. Resolve session gracefully (supports active monitoring, live-preview, and direct stream)
    let session: { id: string; zone_id?: string | null } | null = null;
    if (input.session_id && input.session_id !== 'live-preview' && input.session_id !== 'preview') {
      try {
        session = await sessionRepository.findById(input.session_id);
      } catch {
        session = null;
      }
    }

    if (!session) {
      const runningResult = await sessionRepository.findPaginated({
        status: 'running',
        page: 1,
        limit: 1,
        sortOrder: 'desc',
      });
      if (runningResult.items.length > 0) {
        session = runningResult.items[0];
      } else {
        const cams = await cameraRepository.findAll({});
        const primaryCam = cams[0];
        if (primaryCam) {
          const createdSession = await sessionRepository.create({
            camera_id: primaryCam.id,
            mode: 'live',
            status: 'running',
            start_time: new Date(),
          });
          session = {
            id: createdSession.id,
            zone_id: primaryCam.zone_id,
          };
        }
      }
    }

    const resolvedSessionId = session?.id || null;
    let resolvedZoneId: string | null | undefined = input.zone_id || session?.zone_id;
    if (!resolvedZoneId) {
      const allZones = await zoneRepository.findAll();
      resolvedZoneId = allZones[0]?.id;
    }

    // 2. Insert detection record
    const detection = await detectionRepository.create({
      session_id: resolvedSessionId,
      employee_id: input.employee_id || null,
      identification_method: input.identification_method,
      detected_at: input.detected_at || new Date(),
      snapshot_storage_path: input.snapshot_storage_path || null,
      confidence: input.confidence || null,
    });

    const result: {
      detection: typeof detection;
      complianceStatus: 'SAFE' | 'UNSAFE' | 'UNEVALUATED';
      missingPpe?: string[];
      violationsCreated?: number;
    } = {
      detection,
      complianceStatus: 'UNEVALUATED',
    };

    // 3. Automated Compliance Check & Violation Insertion into Supabase
    const allPpeItems = await db.select().from(ppeItems);
    let missingItemNames: string[] = [];

    if (input.missing_ppe_items !== undefined) {
      missingItemNames = input.missing_ppe_items;
    } else if (input.detected_ppe_items && resolvedZoneId) {
      const zoneRequirements =
        await zoneRepository.getZonePpeRequirements(resolvedZoneId);

      const mandatoryRequirements = zoneRequirements.filter(
        (r) => r.mandatory && r.ppe_name
      );

      const detectedLower = input.detected_ppe_items.map(
        (i) => i.toLowerCase().trim()
      );

      missingItemNames = mandatoryRequirements
        .filter(
          (req) =>
            !detectedLower.some(
              (d) =>
                d.includes(req.ppe_name!.toLowerCase()) ||
                req.ppe_name!.toLowerCase().includes(d)
            )
        )
        .map((r) => r.ppe_name as string);
    }

    if (missingItemNames.length === 0) {
      result.complianceStatus = 'SAFE';
    } else {
      result.complianceStatus = 'UNSAFE';
      result.missingPpe = missingItemNames;

      let createdCount = 0;
      for (const missing of missingItemNames) {
        const mLower = missing.toLowerCase().trim();
        let matched = allPpeItems.find((p) => {
          const pLower = p.name.toLowerCase();
          return pLower.includes(mLower) || mLower.includes(pLower) ||
            (mLower.includes('hardhat') && pLower.includes('helmet')) ||
            (mLower.includes('helmet') && pLower.includes('hardhat')) ||
            (mLower.includes('vest') && pLower.includes('vest'));
        });

        if (!matched) {
          const [insertedPpe] = await db.insert(ppeItems).values({ name: missing }).returning();
          if (insertedPpe) {
            matched = insertedPpe;
            allPpeItems.push(insertedPpe);
          }
        }

        const ppeItemId = matched?.id;
        if (ppeItemId && resolvedZoneId) {
          const violation = await violationRepository.create({
            detection_id: detection.id,
            employee_id: input.employee_id || null,
            zone_id: resolvedZoneId,
            ppe_item_id: ppeItemId,
            severity: 'High',
            status: 'Open',
          });

          // Trigger dashboard notification for the new violation
          await notificationRepository.create({
            violation_id: violation.id,
            recipient_type: 'admin',
            channel: 'dashboard',
            status: 'pending',
          });

          createdCount++;
        }
      }

      result.violationsCreated = createdCount;
      logger.info(
        { detectionId: detection.id, employeeId: input.employee_id, missing: result.missingPpe, count: createdCount },
        'Automated safety violation created from AI detection feed'
      );
    }

    return result;
  }
}

export const detectionService = new DetectionService();
