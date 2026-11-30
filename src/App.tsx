/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useState } from 'react';
import { setAuthToken } from './lib/api';
import type { AuthUser } from './shared/types';
import { LoginPortal } from './components/LoginPortal';
import { StudentPortal } from './components/StudentPortal';
import { FacultyPortal } from './components/FacultyPortal';
import { AdminPortal } from './components/AdminPortal';

export default function App() {
  const [user, setUser] = useState<AuthUser | null>(null);

  const handleLogout = () => {
    setAuthToken(null);
    setUser(null);
  };

  if (!user) {
    return <LoginPortal onLoginSuccess={setUser} />;
  }

  if (user.role === 'student') {
    return (
      <StudentPortal
        user={user}
        onUserUpdated={setUser}
        onLogout={handleLogout}
      />
    );
  }

  if (user.role === 'faculty') {
    return <FacultyPortal user={user} onLogout={handleLogout} />;
  }

  return <AdminPortal user={user} onLogout={handleLogout} />;
}
