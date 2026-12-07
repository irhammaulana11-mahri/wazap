/** Satu aturan "boleh dikirimi" untuk API, engine, dan tampilan chat. */
export type GroupBlock = 'DISABLED' | 'LEFT' | 'ADMIN_ONLY';

export function groupBlock(g: { enabled: boolean; left_at: unknown; announce_only: boolean; is_admin: boolean | null }): GroupBlock | null {
  if (g.left_at !== null) return 'LEFT';
  if (!g.enabled) return 'DISABLED';
  // is_admin NULL = tidak diketahui: biarkan WhatsApp yang memutuskan.
  return g.announce_only && g.is_admin === false ? 'ADMIN_ONLY' : null;
}

/** Kode galat API (409) dan kode galat job untuk tiap sebab. */
export const GROUP_BLOCK_API = { DISABLED: 'GROUP_NOT_ENABLED', LEFT: 'GROUP_LEFT', ADMIN_ONLY: 'GROUP_ADMIN_ONLY' } as const;
export const GROUP_BLOCK_JOB = { DISABLED: 'GROUP_DISABLED', LEFT: 'GROUP_LEFT', ADMIN_ONLY: 'GROUP_ADMIN_ONLY' } as const;
export const GROUP_BLOCK_MESSAGE = {
  DISABLED: 'Grup ini belum diaktifkan', LEFT: 'Nomor sesi sudah tidak berada di grup ini', ADMIN_ONLY: 'Hanya admin grup yang boleh mengirim',
} as const;
