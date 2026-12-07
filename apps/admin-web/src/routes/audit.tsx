import { useInfiniteQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';

import type { AuditLogEntry } from '@roadside/contracts';
import { formatDateTime } from '@roadside/i18n';
import { Button } from '@roadside/ui';

import { api } from '../lib/config.js';
import { RequireAdmin } from '../lib/require-admin.js';

function AuditLog() {
  const { t, i18n } = useTranslation('admin');
  const logs = useInfiniteQuery({
    queryKey: ['audit-all'],
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) =>
      api<{ items: AuditLogEntry[]; nextCursor: string | null }>(
        `/v1/admin/audit-logs${pageParam ? `?before=${pageParam}` : ''}`,
      ),
    getNextPageParam: (last) => last.nextCursor,
  });
  const lng = i18n.language === 'hi' ? 'hi' : 'en';
  return (
    <div className="grid gap-4">
      <h1 className="text-xl font-semibold tracking-tight">{t('audit.title')}</h1>
      <div className="overflow-x-auto rounded-lg border">
        <table className="w-full text-left text-sm">
          <thead className="border-b bg-muted/50 text-muted-foreground">
            <tr>
              <th className="px-3 py-2 font-medium">{t('audit.when')}</th>
              <th className="px-3 py-2 font-medium">{t('audit.actor')}</th>
              <th className="px-3 py-2 font-medium">{t('audit.action')}</th>
              <th className="px-3 py-2 font-medium">{t('audit.entity')}</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {logs.data?.pages
              .flatMap((p) => p.items)
              .map((e) => (
                <tr key={e.id}>
                  <td className="px-3 py-2 whitespace-nowrap text-muted-foreground">
                    {formatDateTime(new Date(e.createdAt), lng)}
                  </td>
                  <td className="px-3 py-2">{e.actorRole}</td>
                  <td className="px-3 py-2 font-mono text-xs">{e.action}</td>
                  <td className="px-3 py-2 font-mono text-xs text-muted-foreground">
                    {e.entityType}
                    {e.entityId ? `:${e.entityId.slice(0, 8)}` : ''}
                  </td>
                </tr>
              ))}
          </tbody>
        </table>
      </div>
      {logs.hasNextPage ? (
        <Button
          variant="outline"
          className="justify-self-start"
          onClick={() => void logs.fetchNextPage()}
        >
          {t('audit.more')}
        </Button>
      ) : null}
    </div>
  );
}

export function AuditPage() {
  return (
    <RequireAdmin>
      <AuditLog />
    </RequireAdmin>
  );
}
