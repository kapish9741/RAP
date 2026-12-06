import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';

import { Button, EmergencyNotice } from '@roadside/ui';

/** Placeholder: the location → vehicle → problem → confirm flow is built in Phase 4. */
export function HelpPage() {
  const { t } = useTranslation();
  return (
    <div className="flex flex-col gap-6">
      <EmergencyNotice />
      <p className="text-muted-foreground">{t('comingSoon')}</p>
      <Button asChild variant="outline">
        <Link to="/">{t('actions.back')}</Link>
      </Button>
    </div>
  );
}
