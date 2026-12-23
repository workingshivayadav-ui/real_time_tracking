import { SetMetadata } from '@nestjs/common';

export type UserRole = 'DRIVER' | 'DISPATCHER' | 'ADMIN';

export const ROLES_KEY = 'roles';
export const Roles = (...roles: UserRole[]) => SetMetadata(ROLES_KEY, roles);

export interface AuthenticatedUser {
  sub: string;
  email: string;
  fullName: string;
  role: UserRole;
  driverId: string | null;
}

