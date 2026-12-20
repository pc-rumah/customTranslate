import { TranslatorWorkspace } from '@/components/TranslatorWorkspace';
import { getDefaultProviderId, getProviderStatuses } from '@/lib/providers';

export const dynamic = 'force-dynamic';

export default function HomePage() {
  const providers = getProviderStatuses();
  const defaultProvider = getDefaultProviderId();

  return (
    <TranslatorWorkspace
      initialProviders={providers}
      initialDefaultProvider={defaultProvider}
    />
  );
}
