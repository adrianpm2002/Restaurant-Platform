import { Navigate, Route, Routes } from "react-router-dom";
import { useAuth } from "./auth/AuthProvider";
import {
  AccountPage,
  AuthCallbackPage,
  ConfigurationPage,
  LoginPage,
  MfaPage,
  PasswordRecoveryPage,
  PasswordUpdatePage,
  ProtectedRoute,
  VerifyEmailPage,
  LockedPage,
} from "./pages";

export function App() {
  const { configurationError } = useAuth();
  if (configurationError) return <ConfigurationPage message={configurationError} />;

  return (
    <Routes>
      <Route path="/" element={<Navigate to="/login" replace />} />
      <Route path="/login" element={<LoginPage />} />
      <Route path="/password-recovery" element={<PasswordRecoveryPage />} />
      <Route path="/password-update" element={<PasswordUpdatePage />} />
      <Route path="/verify-email" element={<VerifyEmailPage />} />
      <Route path="/auth/callback" element={<AuthCallbackPage />} />
      <Route path="/mfa" element={<MfaPage />} />
      <Route path="/locked" element={<LockedPage />} />
      <Route
        path="/account"
        element={
          <ProtectedRoute>
            <AccountPage />
          </ProtectedRoute>
        }
      />
      <Route path="*" element={<Navigate to="/login" replace />} />
    </Routes>
  );
}
