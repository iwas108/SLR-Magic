import { z } from 'zod';
import { isSafeTemplateBasename } from '@/infra/visual/file-template-loader';

export const visualAnatomyQuerySchema = z.object({
  template: z
    .string()
    .min(1)
    .refine((val) => isSafeTemplateBasename(val), {
      message: 'Template must be a safe YAML basename without path separators or "..".',
    })
    .optional(),
  record: z.string().min(1).optional(),
  protocolVersionId: z.string().min(1).optional(),
});

export const visualTemplatesQuerySchema = z.object({
  protocolVersionId: z.string().min(1).optional(),
});

export const validateVisualTemplateBodySchema = z.object({
  yaml: z.string().min(1, 'YAML content is required.'),
  protocolVersionId: z.string().min(1).optional(),
});
