import { prisma } from '../config/prisma';
import { Prisma } from '@prisma/client';

type TxClient = Prisma.TransactionClient | typeof prisma;

export interface NotifyParams {
  type:
    | 'LOW_STOCK'
    | 'PAYMENT_SUCCESS'
    | 'PAYMENT_PENDING'
    | 'PAYMENT_FAILED'
    | 'PAYMENT_REVIEW'
    | 'CREDIT_DUE'
    | 'STOCK_ADJUST'
    | 'SYSTEM';
  severity: 'INFO' | 'SUCCESS' | 'WARNING' | 'ERROR';
  title: string;
  message: string;
  entityType?: string;
  entityId?: string;
  dedupKey?: string;
}

/**
 * Creates a notification safely, deduplicating via unique dedupKey if provided.
 */
export async function createNotification(params: NotifyParams, tx: TxClient = prisma): Promise<void> {
  try {
    if (params.dedupKey) {
      const existing = await tx.notification.findUnique({
        where: { dedupKey: params.dedupKey },
      });
      if (existing) return;
    }

    await tx.notification.create({
      data: {
        type: params.type,
        severity: params.severity,
        title: params.title,
        message: params.message,
        entityType: params.entityType,
        entityId: params.entityId,
        dedupKey: params.dedupKey,
      },
    });
  } catch (err: any) {
    // Ignore unique constraint collision for dedupKey
    if (err?.code === 'P2002') return;
    console.error('Failed to create notification:', err);
  }
}

export async function checkLowStockNotification(
  product: { id: string; name: string; sku: string; quantity: number; minStockLevel: number },
  tx: TxClient = prisma
): Promise<void> {
  if (product.quantity <= product.minStockLevel) {
    const dateKey = new Date().toISOString().slice(0, 10);
    await createNotification(
      {
        type: 'LOW_STOCK',
        severity: product.quantity === 0 ? 'ERROR' : 'WARNING',
        title: product.quantity === 0 ? `Out of stock: ${product.name}` : `Low stock: ${product.name}`,
        message: `${product.name} (SKU: ${product.sku}) has ${product.quantity} unit(s) remaining (minimum: ${product.minStockLevel}).`,
        entityType: 'PRODUCT',
        entityId: product.id,
        dedupKey: `LOW_STOCK:${product.id}:${product.quantity}:${dateKey}`,
      },
      tx
    );
  }
}
