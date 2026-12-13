import type { Request, Response } from 'express';
import { createVeterinarySchema, nearbyVeterinariesQuerySchema, updateVeterinarySchema } from '../validators/veterinary.validator.js';
import { createVeterinaryPlace, deleteVeterinaryPlace, getNearbyPartnerVeterinaries, setVeterinaryTierByGooglePlace, updateVeterinaryPlace } from '../services/veterinary.service.js';

export const getNearbyVeterinaries = async (req: Request, res: Response) => {
  try {
    const parsed = nearbyVeterinariesQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      return res.status(400).json({
        message: 'Parámetros inválidos (lat, lng, radius)',
        errors: parsed.error.flatten(),
      });
    }
    const { lat, lng, radius } = parsed.data;
    const veterinaries = await getNearbyPartnerVeterinaries(lat, lng, radius);
    return res.status(200).json({
      success: true,
      data: veterinaries,
    });
  } catch (error) {
    console.error('🚨 Error obteniendo veterinarias asociadas:', error);
    return res.status(500).json({ message: 'Error interno al obtener veterinarias' });
  }
};
export const promoteGoogleVeterinary = async (req: Request, res: Response) => {
  try {
    const { placeId, tier, phone, openingHours, description } = req.body;
    if (!placeId || !['free', 'featured', 'premium'].includes(tier)) {
      return res.status(400).json({ message: 'Debes enviar placeId y tier (premium, featured o free)' });
    }
    const vet = await setVeterinaryTierByGooglePlace(placeId, tier, { phone, openingHours, description });
    return res.status(200).json({ success: true, data: vet });
  } catch (error: any) {
    return res.status(500).json({ message: error.message || 'Error al actualizar categoría de veterinaria' });
  }
};
export const createVeterinary = async (req: Request, res: Response) => {
  try {
    const parsed = createVeterinarySchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        message: 'Datos de veterinaria inválidos',
        errors: parsed.error.flatten(),
      });
    }
    const created = await createVeterinaryPlace(parsed.data);
    return res.status(201).json({ success: true, data: created });
  } catch (error) {
    console.error('🚨 Error creando veterinaria:', error);
    return res.status(500).json({ message: 'No se pudo crear la veterinaria' });
  }
};
export const updateVeterinary = async (req: Request, res: Response) => {
  try {
    const id = Number(req.params.id);
    if (isNaN(id)) return res.status(400).json({ message: 'ID inválido' });

    const parsed = updateVeterinarySchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        message: 'Datos inválidos para actualizar',
        errors: parsed.error.flatten(),
      });
    }
    const updated = await updateVeterinaryPlace(id, parsed.data);
    return res.status(200).json({ success: true, data: updated });
  } catch (error) {
    console.error('🚨 Error actualizando veterinaria:', error);
    return res.status(500).json({ message: 'No se pudo actualizar la veterinaria' });
  }
};
export const removeVeterinary = async (req: Request, res: Response) => {
  try {
    const id = Number(req.params.id);
    if (isNaN(id)) return res.status(400).json({ message: 'ID inválido' });

    await deleteVeterinaryPlace(id);
    return res.status(200).json({ success: true, message: 'Veterinaria desactivada' });
  } catch (error) {
    console.error('🚨 Error eliminando veterinaria:', error);
    return res.status(500).json({ message: 'No se pudo desactivar la veterinaria' });
  }
};