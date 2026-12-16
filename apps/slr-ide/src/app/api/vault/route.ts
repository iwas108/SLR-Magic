import { handleGetVaultStatus, handleVaultAction } from '@/api/vault-handlers';

export async function GET(): Promise<Response> {
  return handleGetVaultStatus();
}

export async function POST(request: Request): Promise<Response> {
  return handleVaultAction(request);
}
