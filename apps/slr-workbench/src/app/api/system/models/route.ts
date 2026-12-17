import { getDefaultContainer } from '@/infra/container';

export async function GET(): Promise<Response> {
  const container = await getDefaultContainer();
  const specs = container.screening.listModelSpecs();
  const prices = container.screening.listModelPrices();
  const apiModels = container.screening.listLatestApiModels();
  return Response.json({ specs, prices, apiModels });
}
