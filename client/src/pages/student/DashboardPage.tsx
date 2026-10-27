/**
 * Student dashboard — placeholder for Phase 2N.
 */
import { useAuthStore } from '../../store/authStore';
import { useLogout } from '../../features/auth/useLogout';

export default function StudentDashboardPage() {
  const user = useAuthStore((state) => state.user);
  const { logout, isLoggingOut, error } = useLogout();

  return (
    <div style={{ padding: '2rem', fontFamily: 'sans-serif' }}>
      <h1>Student Dashboard</h1>
      <p>Role: <strong>{user?.role}</strong></p>
      <p>Phase 2N — full dashboard implementation pending.</p>
      {error && <p role="alert">{error}</p>}
      <button onClick={() => void logout()} disabled={isLoggingOut}>Log out</button>
    </div>
  );
}
