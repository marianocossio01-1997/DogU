import { z } from "zod";

export const createClientRequestSchema = z.object({
    id_client: z.coerce.number().refine((val) => val > 0, { message: "El id del cliente es obligatorio" }),
    fare_offered: z.coerce.number().refine((val) => val > 0, { message: "La oferta de tarifa es obligatorio" }),
    pickup_lat: z.coerce.number().refine((val) => val !== 0, { message: "La latitud de recogida es obligatorio" }),
    pickup_lng: z.coerce.number().refine((val) => val !== 0, { message: "La longitud de recogida es obligatorio" }),
    destination_lat: z.coerce.number().refine((val) => val !== 0, { message: "La latitud de destino es obligatorio" }),
    destination_lng: z.coerce.number().refine((val) => val !== 0, { message: "La longitud de destino es obligatorio" }),
    pickup_description: z.string().min(2, { message: "La descripcion de recogida es obligatorio" }),
    destination_description: z.string().min(2, { message: "La descripcion de destino es obligatorio" }),
    pet_count: z.coerce.number().int().min(1).max(2).optional().default(1),
    is_night_fare: z.boolean().optional().default(false),
    is_rain_fare: z.boolean().optional().default(false),
    is_emergency: z.boolean().optional().default(false),
    is_business_mode: z.boolean().optional().default(false),
    business_animal_type: z.enum(["COW", "BULL", "PIG", "HORSE", "CHICKEN"]).nullable().optional(),
    business_animal_count: z.coerce.number().int().min(0).optional().default(0),
});
export const assingDriverSchema = z.object({
    id: z.coerce.number().refine((val) => val > 0, { message: "El id de la solicitud es obligatorio" }),
    fare_assigned: z.coerce.number().refine((val) => val > 0, { message: "La oferta de tarifa es obligatorio" }),
    id_driver_assigned: z.coerce.number().refine((val) => val > 0, { message: "El id del conductor es obligatorio" }),
    payment_method: z.enum(["CASH", "CARD"]).optional(),
    id_card: z.coerce.number().optional(), 
});
export const updateClientRequestSchema = z.object({
    id: z.coerce.number().refine((val) => val > 0, { message: "El id de la solicitud es obligatorio" }),
    status: z.string().min(2, { message: "El estado de la solicitud es obligatorio" }),
});
export const updateClientRatingSchema = z.object({
    id: z.coerce.number().refine((val) => val > 0, { message: "El id de la solicitud es obligatorio" }),
    client_rating: z.coerce.number().refine((val) => val > 0, { message: "La calificación del cliente es obligatoria" }),
});
export const updateDriverRatingSchema = z.object({
    id: z.coerce.number().refine((val) => val > 0, { message: "El id de la solicitud es obligatorio" }),
    driver_rating: z.coerce.number().refine((val) => val > 0, { message: "La calificación del conductor es obligatoria" }),
});

export type CreateClientRequestInput = z.infer<typeof createClientRequestSchema>;
export type AssignDriverInput = z.infer<typeof assingDriverSchema>;
export type UpdateClientRequestInput = z.infer<typeof updateClientRequestSchema>;
export type UpdateClientRatingInput = z.infer<typeof updateClientRatingSchema>;
export type UpdateDriverRatingInput = z.infer<typeof updateDriverRatingSchema>;