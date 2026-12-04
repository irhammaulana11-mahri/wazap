import { useEffect } from 'react';

const DEFAULT_TITLE = 'WAZAP — WhatsApp Gateway';
const DEFAULT_DESCRIPTION =
  'WAZAP adalah gateway WhatsApp API multi-tenant dengan manajemen sesi QR, antrean pesan, webhook HMAC, dan pustaka media.';

export function usePageMeta(title: string, description?: string) {
  useEffect(() => {
    const fullTitle = title ? `${title} · WAZAP` : DEFAULT_TITLE;
    document.title = fullTitle;

    const metaDesc = document.querySelector('meta[name="description"]');
    const content = description || DEFAULT_DESCRIPTION;
    if (metaDesc) {
      metaDesc.setAttribute('content', content);
    } else {
      const meta = document.createElement('meta');
      meta.name = 'description';
      meta.content = content;
      document.head.appendChild(meta);
    }
  }, [title, description]);
}
