import {
  handleGetSystemStatus,
  handleUpdateSystemSettings,
} from '@/api/system-handlers';

export async function GET(): Promise<Response> {
  return handleGetSystemStatus();
}

export async function PATCH(request: Request): Promise<Response> {
  return handleUpdateSystemSettings(request);
}
