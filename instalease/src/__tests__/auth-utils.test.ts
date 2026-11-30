/**
 * Authentication Utilities Tests
 * 
 * Unit tests for authentication-related utilities and store.
 * 
 * @module __tests__/auth-utils.test
 */

import { renderHook, act } from '@testing-library/react';
import { beforeEach, describe, expect, it } from '@jest/globals';
import type { User } from '@supabase/supabase-js';
import { useAuthStore } from '@/store/auth-store';

declare const jest: typeof import('@jest/globals').jest;
/**
 * Mock Supabase client
 */
jest.mock('@/lib/supabase/client', () => ({
  supabase: {
    auth: {
      getSession: jest.fn<() => Promise<unknown>>().mockResolvedValue({
        data: { session: null },
        error: null,
      }),
      onAuthStateChange: jest.fn(),
    },
    from: jest.fn(() => ({
      select: jest.fn().mockReturnThis(),
      eq: jest.fn().mockReturnThis(),
      maybeSingle: jest.fn<() => Promise<unknown>>().mockResolvedValue({
        data: null,
        error: { code: 'PGRST116' },
      }),
    })),
  },
}));

describe('Auth Store', () => {
  beforeEach(() => {
    // Reset store state before each test
    useAuthStore.setState(useAuthStore.getInitialState(), true);
  });

  it('should initialize with null user and session', () => {
    const { result } = renderHook(() => useAuthStore());
    expect(result.current.user).toBeNull();
    expect(result.current.session).toBeNull();
    expect(result.current.profile).toBeNull();
    expect(result.current.loading).toBe(true);
  });

  it('should set user correctly', () => {
    const { result } = renderHook(() => useAuthStore());
    const mockUser = {
      id: '123',
      email: 'test@example.com',
      app_metadata: {},
      user_metadata: {},
      aud: 'authenticated',
      created_at: '2026-01-01T00:00:00Z',
    } satisfies User;

    act(() => {
      result.current.setUser(mockUser);
    });

    expect(result.current.user).toEqual(mockUser);
  });

  it('should set profile correctly', () => {
    const { result } = renderHook(() => useAuthStore());
    const mockProfile = {
      user_id: '123',
      shop_id: 'shop-1',
      username: 'testuser',
      full_name: null,
      phone: null,
      avatar_url: null,
      role: 'shop_owner' as const,
      is_active: true,
      last_login: null,
      created_at: '2026-01-01T00:00:00Z',
      updated_at: '2026-01-01T00:00:00Z',
    };

    act(() => {
      result.current.setProfile(mockProfile);
    });

    expect(result.current.profile).toEqual(mockProfile);
  });
});

