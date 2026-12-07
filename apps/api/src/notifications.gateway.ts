import { Injectable, Logger } from '@nestjs/common';
import { WebSocketGateway, OnGatewayInit, OnGatewayConnection, OnGatewayDisconnect, WebSocketServer } from '@nestjs/websockets';
import type { Server, Socket } from 'socket.io';
import { JwtService } from '@nestjs/jwt';
import { PrismaService } from './prisma.service';
import type { Principal } from './guards';
import { socketRooms } from './notification-rules';

type AuthenticatedSocket = Socket & { data: { principal?: Principal; accessToken?: string; refreshTimer?: NodeJS.Timeout } };

@Injectable()
@WebSocketGateway({ cors: { origin: (origin, callback) => callback(null, !origin || origin === (process.env.WEB_ORIGIN ?? 'http://localhost:5173')), credentials: true } })
export class NotificationsGateway implements OnGatewayInit, OnGatewayConnection, OnGatewayDisconnect {
  @WebSocketServer() server!: Server;
  private readonly logger = new Logger(NotificationsGateway.name);

  constructor(private readonly jwt: JwtService, private readonly prisma: PrismaService) {}

  afterInit(server: Server) {
    server.use((socket, next) => { void this.authenticate(socket as AuthenticatedSocket).then(() => next()).catch(() => next(new Error('unauthorized'))); });
  }

  private async authenticate(socket: AuthenticatedSocket) {
    const raw = socket.handshake.auth.token ?? socket.handshake.headers.authorization?.replace(/^Bearer\s+/i, '');
    if (typeof raw !== 'string' || !process.env.JWT_ACCESS_SECRET) throw new Error('unauthorized');
    const claims = await this.jwt.verifyAsync<Principal>(raw, { secret: process.env.JWT_ACCESS_SECRET });
    const membership = await this.prisma.tenant(claims.orgId, (tx) => tx.membership.findFirst({
      where: { id: claims.membershipId, organizationId: claims.orgId, userId: claims.sub, active: true, organization: { active: true } },
      include: { sites: { select: { siteId: true } } },
    }));
    if (!membership) throw new Error('unauthorized');
    const siteIds = membership.allSites
      ? await this.prisma.tenant(claims.orgId, (tx) => tx.site.findMany({ where: { organizationId: claims.orgId }, select: { id: true } }).then((sites) => sites.map((site) => site.id)))
      : membership.sites.map((site) => site.siteId);
    socket.data.principal = { ...claims, role: membership.role, allSites: membership.allSites, siteIds };
    socket.data.accessToken = raw;
  }

  async handleConnection(socket: AuthenticatedSocket) {
    const user = socket.data.principal;
    if (!user) return socket.disconnect(true);
    for (const room of socketRooms(user)) await socket.join(room);
    socket.data.refreshTimer = setInterval(() => { void this.refreshRooms(socket); }, 60_000);
    socket.data.refreshTimer.unref();
  }

  handleDisconnect(socket: AuthenticatedSocket) {
    if (socket.data.refreshTimer) clearInterval(socket.data.refreshTimer);
  }

  private async refreshRooms(socket: AuthenticatedSocket) {
    try {
      const user = socket.data.principal;
      const token = socket.data.accessToken;
      if (!user || !token || !process.env.JWT_ACCESS_SECRET) throw new Error('unauthorized');
      const claims = await this.jwt.verifyAsync<Principal>(token, { secret: process.env.JWT_ACCESS_SECRET });
      const membership = await this.prisma.tenant(claims.orgId, (tx) => tx.membership.findFirst({
        where: { id: claims.membershipId, organizationId: claims.orgId, userId: claims.sub, active: true, organization: { active: true } },
        include: { sites: { select: { siteId: true } } },
      }));
      if (!membership) throw new Error('unauthorized');
      const siteIds = membership.allSites
        ? await this.prisma.tenant(claims.orgId, (tx) => tx.site.findMany({ where: { organizationId: claims.orgId }, select: { id: true } }).then((sites) => sites.map((site) => site.id)))
        : membership.sites.map((site) => site.siteId);
      const current = { ...claims, role: membership.role, allSites: membership.allSites, siteIds };
      const allowedRooms = socketRooms(current);
      for (const room of socket.rooms) if (room !== socket.id && !allowedRooms.includes(room)) await socket.leave(room);
      for (const room of allowedRooms) await socket.join(room);
      socket.data.principal = current;
    } catch (error) {
      this.logger.debug(`Disconnecting socket after auth/scope refresh failed: ${String(error)}`);
      socket.disconnect(true);
    }
  }

  publish(room: string, event: string, payload: Record<string, unknown>) {
    if (!this.server) return;
    this.server.to(room).emit(event, payload);
  }

  publishMany(rooms: string[], event: string, payload: Record<string, unknown>) {
    if (!this.server) return;
    this.server.to(rooms).emit(event, payload);
  }
}
