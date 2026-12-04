import { NestFactory } from '@nestjs/core';
import { Module } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { IcalController, IcalExportController } from './ical.controller';
import { IcalService } from './ical.service';

const service = { exportCalendar: vi.fn().mockResolvedValue('BEGIN:VCALENDAR\r\nVERSION:2.0\r\nEND:VCALENDAR\r\n') };
@Module({ controllers: [IcalController, IcalExportController], providers: [{ provide: IcalService, useValue: service }] })
class TestModule {}

describe('compact calendar HTTP route', () => {
  it('serves the same no-store calendar through the compact and legacy paths', async () => {
    const app = await NestFactory.create(TestModule, { logger: false });
    app.setGlobalPrefix('api/v1');
    await app.listen(0, '127.0.0.1');
    try {
      const base = await app.getUrl();
      const token = 'a'.repeat(32);
      for (const path of [`/ical-export/${token}.ics`, `/ical/export.ics?token=${token}`]) {
        const response = await fetch(`${base}/api/v1${path}`);
        expect(response.status).toBe(200);
        expect(response.headers.get('content-type')).toContain('text/calendar');
        expect(response.headers.get('cache-control')).toBe('no-store');
        expect(await response.text()).toContain('BEGIN:VCALENDAR');
        expect(service.exportCalendar).toHaveBeenLastCalledWith(token);
      }
      expect((await fetch(`${base}/api/v1/ical-export/${'a'.repeat(31)}.ics`)).status).toBe(404);
      expect((await fetch(`${base}/api/v1/ical/export.ics`)).status).toBe(400);
    } finally { await app.close(); }
  });
});
