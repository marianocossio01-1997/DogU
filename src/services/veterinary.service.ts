import { PrismaClient } from '@prisma/client';
import axios from 'axios';

const prisma = new PrismaClient();
function calculateDistanceMeters(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371e3; 
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}
export const getNearbyPartnerVeterinaries = async (lat: number, lng: number, radius: number = 7000) => {
  const activeVets = await prisma.veterinaryPlace.findMany({
    where: { isActive: true },
  });
  return activeVets
    .filter((vet) => calculateDistanceMeters(lat, lng, vet.lat, vet.lng) <= radius)
    .map((vet) => ({
      id: vet.externalId || `partner_${vet.id}`,
      name: vet.name,
      address: vet.address,
      location: {
        lat: vet.lat,
        lng: vet.lng,
      },
      tier: vet.tier,
      phone: vet.phone,
      openingHours: vet.openingHours,
      imageUrl: vet.imageUrl,
      description: vet.description,
    }));
};
export const setVeterinaryTierByGooglePlace = async (
  placeId: string,
  tier: 'free' | 'featured' | 'premium',
  overrides?: { phone?: string; openingHours?: string; description?: string }
) => {
  const apiKey = process.env.GOOGLE_MAPS_API_KEY;
  if (!apiKey) throw new Error('Falta GOOGLE_MAPS_API_KEY en el servidor');
  const url = 'https://maps.googleapis.com/maps/api/place/details/json';
  const { data } = await axios.get(url, {
    params: {
      place_id: placeId,
      fields: 'name,formatted_address,geometry,formatted_phone_number,opening_hours',
      language: 'es',
      key: apiKey,
    },
  });
  if (data.status !== 'OK' || !data.result) {
    throw new Error(`No se encontró la veterinaria en Google Places (${data.status})`);
  }
  const place = data.result;
  const lat = place.geometry.location.lat;
  const lng = place.geometry.location.lng;
  return prisma.veterinaryPlace.upsert({
    where: { externalId: placeId },
    update: {
      tier,
      isActive: true,
      ...(overrides?.phone ? { phone: overrides.phone } : {}),
      ...(overrides?.openingHours ? { openingHours: overrides.openingHours } : {}),
      ...(overrides?.description ? { description: overrides.description } : {}),
    },
    create: {
      externalId: placeId,
      name: place.name,
      address: place.formatted_address || '',
      lat,
      lng,
      tier,
      phone: overrides?.phone || place.formatted_phone_number || null,
      openingHours: overrides?.openingHours || place.opening_hours?.weekday_text?.[0] || null,
      description: overrides?.description || null,
      isActive: true,
    },
  });
};
export const createVeterinaryPlace = async (data: any) => {
  return prisma.veterinaryPlace.create({ data });
};
export const updateVeterinaryPlace = async (id: number, data: any) => {
  return prisma.veterinaryPlace.update({
    where: { id },
    data,
  });
};
export const deleteVeterinaryPlace = async (id: number) => {
  return prisma.veterinaryPlace.update({
    where: { id },
    data: { isActive: false },
  });
};