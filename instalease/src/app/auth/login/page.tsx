/**
 * Login Page
 * 
 * Authentication page for user login.
 * 
 * @module app/auth/login/page
 */

import Login from '@/components/auth/Login';
import { Suspense } from 'react';

/**
 * Login page component
 * 
 * @returns {JSX.Element} Login page
 */
export default function LoginPage() {
  return (
    <Suspense fallback={<p role="status" className="p-8 text-center">Loading sign-in...</p>}>
      <Login />
    </Suspense>
  );
}

