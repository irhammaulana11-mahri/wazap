import type { GatewayDb } from '../../database/gateway.js';
import { createMessageService, type MessageService } from '../messaging/messages.service.js';
import { createTestSendService } from './blast.testsend.service.js';
import { createOptoutService } from './blast.optouts.service.js';
import { createCampaignService } from './blast.campaigns.service.js';
import { createSettingsService } from './blast.settings.service.js';
import { createTemplateService } from './blast.templates.service.js';

/** Blasting (ADR-069): template, pengaturan tersimpan, kampanye. Pengiriman kampanye dilakukan dispatcher (engine/blast-dispatcher.ts). */
export function createBlastService(db: GatewayDb, o: { now?: () => Date; messages?: Pick<MessageService, 'send' | 'sendMedia'> } = {}) {
  return { templates: createTemplateService(db), settings: createSettingsService(db), campaigns: createCampaignService(db, o), optouts: createOptoutService(db),
    testSend: createTestSendService(db, { messages: o.messages ?? createMessageService(db) }) };
}
export type BlastService = ReturnType<typeof createBlastService>;
