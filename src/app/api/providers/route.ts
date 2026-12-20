import { NextResponse } from 'next/server';
import { getDefaultProviderId, getProviderStatuses } from '@/lib/providers';

export const dynamic = 'force-dynamic';

export async function GET() {
  return NextResponse.json(
    {
      defaultProvider: getDefaultProviderId(),
      providers: getProviderStatuses(),
    },
    {
      headers: {
        'Cache-Control': 'no-store',
      },
    },
  );
}
