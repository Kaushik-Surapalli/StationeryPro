import { prisma } from '../config/prisma';
import { Prisma } from '@prisma/client';

type TxClient = Prisma.TransactionClient | typeof prisma;

export interface AuditParams {
  userId?: string | null;
  userName: string;
  action: string;
  entityType: string;
  entityId?: string | null;
  details?: Record<string, unknown> | string;
  ipAddress?: string | null;
}

export async function logAudit(params: AuditParams, tx: TxClient = prisma): Promise<void> {
  try {
    await tx.auditLog.create({
      data: {
        userId: params.userId || null,
        userName: params.userName,
        action: params.action,
        entityType: params.entityType,
        entityId: params.entityId || null,
        details:
          typeof params.details === 'string'
            ? params.details
            : params.details
              ? JSON.stringify(params.details)
              : null,
        ipAddress: params.ipAddress || null,
      },
    });
  } catch (err) {
    console.error('Failed to write audit log:', err);
  }
}
