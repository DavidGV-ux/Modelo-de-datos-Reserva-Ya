import { describe, expect, it } from 'vitest';
import { CatalogUseCases } from '../../src/application/usecases/catalog/catalog.usecases';
import { Service, Tenant } from '../../src/domain/entities';

function pngDataUrl(width: number, height: number): string {
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = Buffer.alloc(25);
  ihdr.writeUInt32BE(13, 0);
  ihdr.write('IHDR', 4, 'ascii');
  ihdr.writeUInt32BE(width, 8);
  ihdr.writeUInt32BE(height, 12);
  return `data:image/png;base64,${Buffer.concat([signature, ihdr]).toString('base64')}`;
}

const tenant = { tenantId: 't_photos', slug: 'cafe-cloud', version: 1 } as unknown as Tenant;

function setup() {
  let current = {
    id: 'svc1',
    tenantId: tenant.tenantId,
    name: 'Corte',
    price: 100,
    currency: 'COP',
    durationMinutes: 30,
    active: true,
    version: 1,
    photos: [null, null],
  } as Service;
  const saved: Array<{ slot: number }> = [];
  const deleted: number[] = [];
  const usecases = new CatalogUseCases({
    services: {
      findById: async () => current,
      update: async (service: Service) => {
        current = service;
        return service;
      },
    },
    tenants: {
      findById: async () => tenant,
      findBySlug: async () => tenant,
    },
    tenantAssets: {
      saveServicePhoto: async (input: { slot: number }) => saved.push(input),
      deleteServicePhoto: async (_tenantId: string, _serviceId: string, slot: number) => deleted.push(slot),
    },
  } as any);
  return { usecases, saved, deleted, current: () => current };
}

describe('CatalogUseCases fotos de servicio', () => {
  it('guarda hasta 2 ranuras y elimina solo la pedida', async () => {
    const { usecases, saved, deleted, current } = setup();
    const base = { tenantId: tenant.tenantId, serviceId: 'svc1', actor: 'test' };
    const image = pngDataUrl(64, 64);

    const first = await usecases.uploadServicePhoto({ ...base, expectedVersion: 1, slot: 0, image });
    expect(first.photos?.[0]).toMatch(/^\/public\/tenants\/cafe-cloud\/services\/svc1\/photos\/0\?v=/);
    expect(first.photos?.[1]).toBeNull();

    const second = await usecases.uploadServicePhoto({
      ...base,
      expectedVersion: first.version,
      slot: 1,
      image,
    });
    expect(second.photos?.[0]).toBe(first.photos?.[0]);
    expect(second.photos?.[1]).toMatch(/\/photos\/1\?v=/);
    expect(saved.map((i) => i.slot)).toEqual([0, 1]);

    const removed = await usecases.removeServicePhoto({
      ...base,
      expectedVersion: second.version,
      slot: 0,
    });
    expect(removed.photos?.[0]).toBeNull();
    expect(removed.photos?.[1]).toBe(second.photos?.[1]);
    expect(deleted).toEqual([0]);
    expect(current().photos).toEqual(removed.photos);
  });
});
