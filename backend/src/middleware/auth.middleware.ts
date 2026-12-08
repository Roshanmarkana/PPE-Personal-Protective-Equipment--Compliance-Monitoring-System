import { FastifyRequest, FastifyReply } from 'fastify';
import { getSupabaseClient } from '../integrations/supabase/supabase-client.js';
import { env } from '../config/env.js';
import { AdminUser } from '../types/common.js';
import { UnauthorizedError } from '../utils/errors.js';

declare module 'fastify' {
  interface FastifyRequest {
    user?: AdminUser;
  }
}

const DEV_ADMIN_USER: AdminUser = {
  id: '00000000-0000-0000-0000-000000000001',
  email: 'admin@safeguard.com',
  role: 'ADMIN',
};

const AI_WORKER_USER: AdminUser = {
  id: '00000000-0000-0000-0000-000000000002',
  email: 'ai-worker@safeguard.local',
  role: 'ADMIN',
};

export async function adminAuthMiddleware(request: FastifyRequest, _reply: FastifyReply) {
  const apiKeyHeader = request.headers['x-api-key'];
  const providedApiKey = Array.isArray(apiKeyHeader) ? apiKeyHeader[0] : apiKeyHeader;

  // 1. Service-to-service authentication for Python AI Worker via X-API-Key
  if (providedApiKey !== undefined) {
    if (env.AI_SERVICE_API_KEY && providedApiKey === env.AI_SERVICE_API_KEY) {
      request.user = AI_WORKER_USER;
      return;
    }
    if (!env.AI_SERVICE_API_KEY && env.NODE_ENV !== 'production') {
      request.user = AI_WORKER_USER;
      return;
    }
    throw new UnauthorizedError('Invalid AI service API key');
  }

  // 2. Bearer token verification
  const authHeader = request.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    throw new UnauthorizedError('Missing or invalid Authorization header');
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    throw new UnauthorizedError('Authentication token is empty');
  }

  // Development admin token (disabled in production unless explicitly dev mode)
  if (token === 'dev-admin-token' && env.NODE_ENV !== 'production') {
    request.user = DEV_ADMIN_USER;
    return;
  }

  // 3. Supabase Auth JWT verification
  try {
    const supabase = getSupabaseClient();
    const { data, error } = await supabase.auth.getUser(token);

    if (error) {
      console.error('[AUTH] Supabase verification failed:', error.message);
    } else if (data?.user) {
      request.user = {
        id: data.user.id,
        email: data.user.email || 'admin@safeguard.com',
        role: 'ADMIN',
      };
      return;
    } else {
      console.error('[AUTH] Supabase returned no user.');
    }
  }
  catch (err) {
    console.error(
      '[AUTH] Supabase client error:',
      err instanceof Error ? err.message : String(err)
    );
  }


  throw new UnauthorizedError('Invalid or expired authentication token');
}
