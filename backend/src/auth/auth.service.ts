import { Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcryptjs';
import { DatabaseService } from '../database/database.service';
import { AuthenticatedUser, UserRole } from './auth.types';

interface UserRow {
  id: string;
  email: string;
  password_hash: string;
  full_name: string;
  role: UserRole;
  is_active: boolean;
  driver_id: string | null;
}

@Injectable()
export class AuthService {
  constructor(
    private readonly db: DatabaseService,
    private readonly jwtService: JwtService,
  ) {}

  async login(email: string, password: string) {
    const res = await this.db.query<UserRow>(
      `SELECT u.id, u.email, u.password_hash, u.full_name, u.role, u.is_active, d.id AS driver_id
       FROM users u
       LEFT JOIN drivers d ON d.user_id = u.id
       WHERE LOWER(u.email) = LOWER($1)
       LIMIT 1`,
      [email.trim()],
    );

    const user = res.rows[0];
    if (!user || !user.is_active) {
      throw new UnauthorizedException({
        errorCode: 'INVALID_CREDENTIALS',
        message: 'Invalid email or password',
      });
    }

    const valid = await bcrypt.compare(password, user.password_hash);
    if (!valid) {
      throw new UnauthorizedException({
        errorCode: 'INVALID_CREDENTIALS',
        message: 'Invalid email or password',
      });
    }

    const payload: AuthenticatedUser = {
      sub: user.id,
      email: user.email,
      fullName: user.full_name,
      role: user.role,
      driverId: user.driver_id,
    };

    const accessToken = await this.jwtService.signAsync(payload);
    return {
      accessToken,
      tokenType: 'Bearer',
      user: payload,
    };
  }

  async verifyToken(token: string): Promise<AuthenticatedUser> {
    return this.jwtService.verifyAsync<AuthenticatedUser>(token);
  }
}

