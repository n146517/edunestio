/** School access control (logins and custom roles). Snake_case matches the API's jsonb. */
export interface AccessPermission { code: string; description: string | null; }
export interface AccessModule { module: string; permissions: AccessPermission[]; }
export interface AccessRole {
  role_id: number;
  name: string;
  description: string | null;
  /** True for roles this school created; built-in roles are read-only. */
  is_custom: boolean;
  permissions: string[];
  user_count: number;
}
export interface AccessUserRole { role_id: number; name: string; }
export interface AccessUser {
  user_id: number;
  username: string;
  full_name: string | null;
  email: string | null;
  is_active: boolean;
  last_login_at: string | null;
  roles: AccessUserRole[];
}
export interface AccessRoleSave { name: string; description: string | null; permissions: string[]; }
export interface AccessUserSave { username?: string; fullName: string; email: string | null; password?: string; roleIds: number[]; }