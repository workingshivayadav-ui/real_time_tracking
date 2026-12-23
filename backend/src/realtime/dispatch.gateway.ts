import { Logger } from '@nestjs/common';
import {
  ConnectedSocket,
  MessageBody,
  OnGatewayConnection,
  OnGatewayDisconnect,
  OnGatewayInit,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import { Server, Socket } from 'socket.io';
import { AuthService } from '../auth/auth.service';
import { AuthenticatedUser } from '../auth/auth.types';

export interface DriverLocationBroadcast {
  driverId: string;
  driverName: string;
  driverStatus: string;
  isTracking: boolean;
  bookingId: string | null;
  latitude: number;
  longitude: number;
  accuracy: number | null;
  heading: number | null;
  speed: number | null;
  recordedAt: string;
  receivedAt: string;
  geofences: Array<{ id: string; name: string; zoneType: string }>;
  eta: { distanceMeters: number; etaSeconds: number; etaMinutes: number } | null;
}

interface AuthedSocket extends Socket {
  data: {
    user?: AuthenticatedUser;
  };
}

@WebSocketGateway({
  cors: {
    origin: '*',
    credentials: true,
  },
  transports: ['websocket', 'polling'],
})
export class DispatchGateway
  implements OnGatewayInit, OnGatewayConnection, OnGatewayDisconnect
{
  @WebSocketServer()
  server!: Server;

  private readonly logger = new Logger(DispatchGateway.name);

  constructor(private readonly authService: AuthService) {}

  afterInit() {
    this.logger.log('Socket.IO DispatchGateway initialized');
  }

  async handleConnection(client: AuthedSocket) {
    try {
      const token = this.extractToken(client);
      if (!token) {
        this.logger.warn(`Socket ${client.id} rejected: missing JWT token`);
        client.emit('auth:error', { errorCode: 'MISSING_AUTH_TOKEN', message: 'Token required' });
        client.disconnect(true);
        return;
      }

      const user = await this.authService.verifyToken(token);
      client.data.user = user;

      if (user.role === 'DISPATCHER' || user.role === 'ADMIN') {
        await client.join('dispatchers');
        this.logger.log(`Dispatcher connected: ${user.email} (${client.id})`);
      } else if (user.role === 'DRIVER' && user.driverId) {
        await client.join(`driver:${user.driverId}`);
        this.logger.log(`Driver connected: ${user.driverId} (${client.id})`);
      } else {
        client.disconnect(true);
        return;
      }

      client.emit('connection:authenticated', {
        user: { email: user.email, role: user.role, driverId: user.driverId },
        serverTime: new Date().toISOString(),
      });
    } catch {
      this.logger.warn(`Socket ${client.id} rejected: invalid JWT token`);
      client.emit('auth:error', { errorCode: 'INVALID_AUTH_TOKEN', message: 'Invalid token' });
      client.disconnect(true);
    }
  }

  handleDisconnect(client: AuthedSocket) {
    const user = client.data?.user;
    if (user) {
      this.logger.log(`Socket disconnected: ${user.email} (${client.id})`);
    }
  }

  @SubscribeMessage('subscribe:driver')
  async handleSubscribeDriver(
    @ConnectedSocket() client: AuthedSocket,
    @MessageBody() payload: { driverId?: string },
  ) {
    const user = client.data?.user;
    if (!user) {
      return { ok: false, errorCode: 'UNAUTHORIZED' };
    }
    if (!payload?.driverId) {
      return { ok: false, errorCode: 'INVALID_DRIVER_ID' };
    }
    if (user.role === 'DRIVER' && user.driverId !== payload.driverId) {
      return { ok: false, errorCode: 'FORBIDDEN' };
    }
    await client.join(`driver:${payload.driverId}`);
    return { ok: true, subscribedTo: payload.driverId };
  }

  @SubscribeMessage('unsubscribe:driver')
  async handleUnsubscribeDriver(
    @ConnectedSocket() client: AuthedSocket,
    @MessageBody() payload: { driverId?: string },
  ) {
    if (payload?.driverId) {
      await client.leave(`driver:${payload.driverId}`);
    }
    return { ok: true };
  }

  broadcastLocationUpdate(payload: DriverLocationBroadcast) {
    if (!this.server) return;
    this.server.to('dispatchers').emit('driver:location_updated', payload);
    this.server.to(`driver:${payload.driverId}`).emit('driver:location_updated', payload);
  }

  broadcastDriverStatusChange(payload: {
    driverId: string;
    status: string;
    isTracking: boolean;
    updatedAt: string;
  }) {
    if (!this.server) return;
    this.server.to('dispatchers').emit('driver:status_changed', payload);
    this.server.to(`driver:${payload.driverId}`).emit('driver:status_changed', payload);
  }

  broadcastBookingUpdate(payload: {
    bookingId: string;
    driverId: string | null;
    status: string;
    updatedAt: string;
  }) {
    if (!this.server) return;
    this.server.to('dispatchers').emit('booking:updated', payload);
    if (payload.driverId) {
      this.server.to(`driver:${payload.driverId}`).emit('booking:updated', payload);
    }
  }

  getConnectedMetrics() {
    if (!this.server) {
      return { totalClients: 0, dispatcherClients: 0 };
    }
    const dispatcherRoom = this.server.sockets.adapter.rooms.get('dispatchers');
    return {
      totalClients: this.server.sockets.sockets.size,
      dispatcherClients: dispatcherRoom ? dispatcherRoom.size : 0,
    };
  }

  private extractToken(client: Socket): string | null {
    const authToken = client.handshake.auth?.token;
    if (typeof authToken === 'string' && authToken.trim()) {
      return authToken.replace(/^Bearer\s+/i, '').trim();
    }
    const headerAuth = client.handshake.headers?.authorization;
    if (typeof headerAuth === 'string' && headerAuth.startsWith('Bearer ')) {
      return headerAuth.slice(7).trim();
    }
    const queryToken = client.handshake.query?.token;
    if (typeof queryToken === 'string' && queryToken.trim()) {
      return queryToken.trim();
    }
    return null;
  }
}

