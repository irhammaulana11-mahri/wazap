import type { GatewayDb } from '../../database/gateway.js';
import { createCampaignService } from './blast.campaigns.service.js';
import { createSettingsService } from './blast.settings.service.js';
import { createTemplateService } from './blast.templates.service.js';

/** Blasting (ADR-069): template, pengaturan tersimpan, kampanye. Pengiriman kampanye dilakukan dispatcher (engine/blast-dispatcher.ts). */
export function createBlastService(db: GatewayDb, o: { now?: () => Date } = {}) {
  return { templates: createTemplateService(db), settings: createSettingsService(db), campaigns: createCampaignService(db, o) };
}
export type BlastService = ReturnType<typeof createBlastService>;
