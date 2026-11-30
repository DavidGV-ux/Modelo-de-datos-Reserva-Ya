import { describe, expect, it } from 'vitest';
import {
  encryptRefundBank,
  normalizeRefundEvidence,
  REFUND_EVIDENCE_LIMITS,
} from '../../src/domain/rules/refund-rules';
import { decryptBankAccount } from '../../src/shared/crypto';
import { RefundCasesUseCases } from '../../src/application/usecases/refunds/refund-cases.usecases';
import { RefundCase } from '../../src/domain/entities';

const png = (size = 1024) => ({
  name: 'prueba.png',
  contentType: 'image/png',
  dataUrl: `data:image/png;base64,${Buffer.alloc(size).toString('base64')}`,
});

const baseCase: RefundCase = {
  id: 'case1',
  tenantId: 'tenant1',
  appointmentId: 'appointment1',
  category: 'study',
  status: 'pending',
  amount: 50000,
  currency: 'COP',
  evidence: [],
  bankNameEncrypted: 'iv:tag:cipher',
  bankAccountEncrypted: 'iv:tag:cipher',
  bankAccountLast4: '7890',
  client: { name: 'Ana', email: 'ana@example.com' },
  serviceName: 'Corte',
  startTime: '2026-11-20T10:00:00.000Z',
  createdAt: '2026-11-19T10:00:00.000Z',
  version: 1,
};

describe('reglas de casos de devolución', () => {
  it('acepta hasta 5 evidencias y rechaza el exceso', () => {
    expect(normalizeRefundEvidence(Array.from({ length: 5 }, () => png()), 'client', '')).toHaveLength(5);
    expect(() => normalizeRefundEvidence(Array.from({ length: 6 }, () => png()), 'client', '')).toThrow(
      /too many evidence files/,
    );
  });

  it('rechaza archivos de más de 2 MB y lotes de más de 8 MB', () => {
    const big = png(REFUND_EVIDENCE_LIMITS.maxBytesPerFile + 1);
    expect(() => normalizeRefundEvidence([big], 'client', '')).toThrow(/2 MB/);
    const total = Array.from({ length: 5 }, () => png(2 * 1024 * 1024));
    expect(() => normalizeRefundEvidence(total, 'client', '')).toThrow(/8 MB/);
  });

  it('cifra banco y cuenta y expone solo los últimos 4 dígitos al negocio', async () => {
    const bank = encryptRefundBank({ bankName: 'Bancolombia', accountNumber: '123 456 7890' });
    expect(bank?.bankNameEncrypted).not.toContain('Bancolombia');
    expect(bank?.bankAccountEncrypted).not.toContain('1234567890');
    expect(bank?.bankAccountLast4).toBe('7890');
    expect(decryptBankAccount(bank!.bankAccountEncrypted!)).toBe('1234567890');

    const usecases = new RefundCasesUseCases(
      {
        refundCases: { listByTenant: async () => [baseCase] } as never,
        appointments: {} as never,
        tenants: {} as never,
        paymentTransactions: {} as never,
      },
      {} as never,
      {} as never,
    );
    const [dto] = await usecases.listForOwner('tenant1');
    expect(dto.bankAccountLast4).toBe('7890');
    expect(dto).not.toHaveProperty('bank');
    expect(JSON.stringify(dto)).not.toContain('bankAccountEncrypted');
  });
});
