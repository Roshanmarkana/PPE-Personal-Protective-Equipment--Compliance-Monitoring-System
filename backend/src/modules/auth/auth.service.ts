import { LoginInput } from './auth.schema.js';
import { getSupabaseClient } from '../../integrations/supabase/supabase-client.js';
import { UnauthorizedError } from '../../utils/errors.js';
import { env } from '../../config/env.js';
import { AdminUser } from '../../types/common.js';

export class AuthService {
  async login(input: LoginInput) {
    // Allow built-in development admin credentials when not in production
    if (
      env.NODE_ENV !== 'production' &&
      input.email.toLowerCase() === 'admin@safeguard.com' &&
      input.password === 'admin123'
    ) {
      return {
        user: {
          id: '00000000-0000-0000-0000-000000000001',
          email: 'admin@safeguard.com',
          name: 'System Admin',
          role: 'ADMIN',
        },
        accessToken: 'dev-admin-token',
      };
    }

    if (
      !env.SUPABASE_URL ||
      env.SUPABASE_URL.includes('example.supabase.co') ||
      env.SUPABASE_URL.includes('your-project.supabase.co') ||
      !env.SUPABASE_ANON_KEY ||
      env.SUPABASE_ANON_KEY === 'anon-key' ||
      env.SUPABASE_ANON_KEY === 'your-supabase-anon-key'
    ) {
      throw new UnauthorizedError('Invalid admin email or password');
    }

    const supabase = getSupabaseClient();
    const { data, error } = await supabase.auth.signInWithPassword({
      email: input.email,
      password: input.password,
    });

    if (error || !data.session) {
      throw new UnauthorizedError(error?.message || 'Invalid admin email or password');
    }

    return {
      user: {
        id: data.user.id,
        email: data.user.email,
        name: data.user.user_metadata?.name || 'System Admin',
        role: 'ADMIN',
      },
      accessToken: data.session.access_token,
      refreshToken: data.session.refresh_token,
    };
  }

  async logout() {
    if (
      env.SUPABASE_URL &&
      !env.SUPABASE_URL.includes('example.supabase.co') &&
      !env.SUPABASE_URL.includes('your-project.supabase.co') &&
      env.SUPABASE_ANON_KEY &&
      env.SUPABASE_ANON_KEY !== 'anon-key' &&
      env.SUPABASE_ANON_KEY !== 'your-supabase-anon-key'
    ) {
      try {
        const supabase = getSupabaseClient();
        await supabase.auth.signOut();
      } catch {
        // Ignore if session already invalid
      }
    }
    return { message: 'Logged out successfully' };
  }

  async getMe(user: AdminUser) {
    return {
      id: user.id,
      email: user.email,
      name: user.email === 'admin@safeguard.com' ? 'System Admin' : user.email.split('@')[0],
      role: user.role,
    };
  }
}

export const authService = new AuthService();
