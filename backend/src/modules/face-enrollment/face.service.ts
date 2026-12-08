import { eq } from 'drizzle-orm';
import { db } from '../../db/index.js';
import { faceEmbeddings } from '../../db/schema/face-embeddings.js';
import { employees } from '../../db/schema/employees.js';
import { NotFoundError } from '../../utils/errors.js';
import { aiClient } from '../../integrations/ai/ai-client.js';
import { storageService } from '../../integrations/supabase/storage.service.js';
import { logger } from '../../utils/logger.js';

export class FaceService {
  async enrollFace(employeeId: string, imageBuffer?: Buffer, mimeType = 'image/jpeg') {
    // 1. Verify employee exists
    const emp = await db.select().from(employees).where(eq(employees.id, employeeId)).limit(1);
    if (!emp[0]) throw new NotFoundError(`Employee with ID ${employeeId}`);

    let storagePath = emp[0].photo_storage_path;

    // 2. Upload face image to Supabase Storage (or local fallback) if binary provided
    if (imageBuffer) {
      const filename = `face-${Date.now()}.jpg`;
      const candidatePath = storageService.getEmployeePhotoPath(employeeId, filename);
      storagePath = await storageService.uploadFile({
        path: candidatePath,
        fileBuffer: imageBuffer,
        contentType: mimeType,
      });

      // Update employee photo path
      await db.update(employees).set({ photo_storage_path: storagePath }).where(eq(employees.id, employeeId));
    }

    // 3. Dispatch to Python AI worker to compute 512-d vector (InsightFace / ArcFace)
    const publicImageUrl =
      storagePath && !storagePath.startsWith('local://')
        ? storageService.getPublicUrl(storagePath)
        : undefined;

    const aiResponse = await aiClient.generateFaceEmbedding({
      employeeId,
      imageBuffer,
      imageUrl: publicImageUrl,
    });

    if (aiResponse.success && aiResponse.embedding && aiResponse.embedding.length > 0) {
      // Replace prior embeddings for this employee so re-enrollment stays clean
      await db.delete(faceEmbeddings).where(eq(faceEmbeddings.employee_id, employeeId));

      const inserted = await db
        .insert(faceEmbeddings)
        .values({
          employee_id: employeeId,
          embedding: aiResponse.embedding,
        })
        .returning();

      // Notify running AI worker to refresh in-memory vector registry immediately
      void aiClient.syncFaceEmbeddings();

      return {
        status: 'completed',
        faceDetected: true,
        confidence: aiResponse.confidence,
        embeddingId: inserted[0]?.id,
        photoStoragePath: storagePath,
        message: 'Face biometric embedding successfully generated and registered into pgvector.',
      };
    }

    // AI worker responded online, but no clear face was detected in the image
    if (!aiResponse.aiOffline && aiResponse.faceDetected === false) {
      return {
        status: 'no_face_detected',
        faceDetected: false,
        confidence: aiResponse.confidence || 0,
        photoStoragePath: storagePath,
        message: aiResponse.message || 'No face detected in the provided photo. Please capture a clear frontal face.',
      };
    }

    logger.info(
      { employeeId },
      'Face image preserved in Storage. AI vector embedding queued pending Python AI worker connection.'
    );

    return {
      status: 'pending_ai_service',
      faceDetected: true,
      photoStoragePath: storagePath,
      message:
        'Face photo uploaded successfully. Biometric embedding will be indexed once Python AI worker connects.',
    };
  }

  async getEmbeddingStatus(employeeId: string) {
    const records = await db
      .select({
        id: faceEmbeddings.id,
        created_at: faceEmbeddings.created_at,
      })
      .from(faceEmbeddings)
      .where(eq(faceEmbeddings.employee_id, employeeId));

    return {
      employeeId,
      isRegistered: records.length > 0,
      totalEmbeddings: records.length,
      lastUpdated: records[0]?.created_at || null,
    };
  }

  async getAllRegisteredEmbeddings() {
    const records = await db
      .select({
        embeddingId: faceEmbeddings.id,
        employeeId: faceEmbeddings.employee_id,
        embedding: faceEmbeddings.embedding,
        employeeName: employees.name,
        designation: employees.designation,
        departmentName: employees.department_name,
        photoStoragePath: employees.photo_storage_path,
      })
      .from(faceEmbeddings)
      .innerJoin(employees, eq(faceEmbeddings.employee_id, employees.id));

    return records;
  }
}

export const faceService = new FaceService();
