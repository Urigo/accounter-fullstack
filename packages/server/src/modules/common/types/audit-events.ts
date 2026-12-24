export type AuditAction =
  | 'INVITATION_CREATED'
  | 'INVITATION_ACCEPTED'
  | 'INVITATION_REVOKED'
  | 'INVITATION_EXPIRED_CLEANUP'
  | 'API_KEY_CREATED'
  | 'API_KEY_REVOKED'
  | 'BUSINESS_USER_REMOVED'
  | 'USER_LOGIN'
  | 'USER_LOGOUT'
  | 'USER_SESSIONS_ENDED'
  | 'SIGN_IN_METHOD_ADDED'
  | 'SIGN_IN_METHOD_REMOVED'
  | 'ACCESS_TOKEN_CREATED'
  | 'ACCESS_TOKEN_REVOKED'
  | 'APP_CONNECTED'
  | 'APP_DISCONNECTED'
  | 'USER_ROLE_CHANGED'
  | 'LEDGER_LOCKED'
  | 'LEDGER_UNLOCKED'
  | 'SORT_CODE_CLASSIFICATION_CHANGED'
  | 'FINANCIAL_ENTITY_CLASSIFICATION_CHANGED'
  | 'BUSINESSES_MERGED'
  | 'SHAAM6111_SETTINGS_UPDATED';

export interface AuditEvent {
  ownerId?: string;
  userId?: string;
  auth0UserId?: string;
  action: AuditAction;
  entity?: string;
  entityId?: string;
  details?: Record<string, unknown>;
  ipAddress?: string;
}
