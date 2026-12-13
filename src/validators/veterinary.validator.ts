import { z } from 'zod';

export const nearbyVeterinariesQuerySchema = z.object({
  lat: z.coerce.number().min(-90).max(90),
  lng: z.coerce.number().min(-180).max(180),
  radius: z.coerce.number().positive().max(50000).optional().default(7000),
});
export const createVeterinarySchema = z.object({
  externalId: z.string().trim().optional().nullable(),
  name: z.string().trim().min(2, 'El nombre es obligatorio'),
  address: z.string().trim().min(3, 'La dirección es obligatoria'),
  lat: z.coerce.number().min(-90).max(90),
  lng: z.coerce.number().min(-180).max(180),
  tier: z.enum(['free', 'featured', 'premium']).default('featured'),
  phone: z.string().trim().optional().nullable(),
  openingHours: z.string().trim().optional().nullable(),
  imageUrl: z.string().trim().optional().nullable(),
  description: z.string().trim().optional().nullable(),
  isActive: z.boolean().optional().default(true),
});
export const updateVeterinarySchema = createVeterinarySchema.partial();