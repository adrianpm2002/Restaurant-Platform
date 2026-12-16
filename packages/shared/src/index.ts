export interface AuthenticatedPrincipal {
  id: string;
  email: string | null;
  account_status: "active";
  mfa_required: boolean;
  assurance_level: string;
}

export interface AuthPolicy {
  mfa_required: boolean;
  assurance_level: string;
}

export interface AuthSessionRecord {
  session_id: string;
  created_at: string;
  last_seen_at: string;
  expires_at: string;
  device_label: string | null;
  is_current: boolean;
}
